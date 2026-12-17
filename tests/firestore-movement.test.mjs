import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const asModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;

// SDK fake: sem rede, sem autenticação, sem acessar o projeto Firebase da demo.
// Exercita o adaptador real firestore.js e seu callback, inclusive a religação da UI.
async function importarAdaptadorFake() {
  const source = await readFile(new URL('../web/firestore.js', import.meta.url), 'utf8');
  const model = asModule(await readFile(new URL('../web/model.js', import.meta.url), 'utf8'));
  const helper = asModule((await readFile(new URL('../web/movement-transaction.js', import.meta.url), 'utf8'))
    .replace("'./model.js'", JSON.stringify(model)));
  const sdk = asModule(`
    export const getFirestore = () => ({});
    export const collection = (...args) => ({ path: args.slice(1) });
    export const doc = (...args) => ({ id: args.length === 1 ? 'movement-id' : args.at(-1) });
    export const serverTimestamp = () => 'SERVER_TIME';
    export const increment = (delta) => ({ delta });
    export const addDoc = () => {}, deleteDoc = () => {};
    export const setDoc = () => { throw new Error('editar não pode recriar um produto removido'); };
    export const getDocs = () => {}, getDoc = () => {}, query = (ref) => ref, orderBy = () => {};
    export const updateDoc = (ref, fields) => ({ ref, fields });
    export const onSnapshot = (ref, next) => {
      next({ docs: [{ id: ref.path.at(-1) + '-real', data: () => ({ id: 'id-interno-antigo', nome: 'Mouse' }) }] });
      return () => {};
    };
    export const writeBatch = () => { throw new Error('writeBatch não protege leitura concorrente'); };
    export async function runTransaction(db, callback) {
      const writes = [];
      const attempt = balance => ({
        get: async () => ({ exists: () => true, data: () => ({ nome: 'Atual', quantidade: balance }) }),
        update: (ref, data) => writes.push(data), set: () => {},
      });
      await callback(attempt(10)); // tentativa descartada pelo SDK por conflito
      writes.length = 0;
      await callback(attempt(6)); // outra retirada já consumiu quatro unidades
      return writes.map(d => ({ ...d, quantidade: 6 + d.quantidade.delta }));
    }
  `);
  const code = source
    .replace(/'https:\/\/www.gstatic.com\/firebasejs\/[^']+firebase-app.js'/,
      JSON.stringify(asModule('export const initializeApp = () => ({});')))
    .replace(/'https:\/\/www.gstatic.com\/firebasejs\/[^']+firebase-auth.js'/,
      JSON.stringify(asModule('export const getAuth = () => ({}); export const signInAnonymously = () => {}; export const signInWithEmailAndPassword = () => {}, signOut = () => {}, updatePassword = () => {}, reauthenticateWithCredential = () => {}, sendPasswordResetEmail = () => {}, onAuthStateChanged = () => {}; export const EmailAuthProvider = {};')))
    .replace(/'https:\/\/www.gstatic.com\/firebasejs\/[^']+firebase-app-check.js'/,
      JSON.stringify(asModule('export const initializeAppCheck = () => {}; export const ReCaptchaEnterpriseProvider = class {};' )))
    .replace(/'https:\/\/www.gstatic.com\/firebasejs\/[^']+firebase-firestore.js'/, JSON.stringify(sdk))
    .replace("'./movement-transaction.js'", JSON.stringify(helper));
  return import(asModule(code));
}

test('adaptador usa runTransaction e recalcula no retry, sem writeBatch/saldo do navegador', async () => {
  const { registrarMovimentacao } = await importarAdaptadorFake();
  const writes = await registrarMovimentacao('fake-user', { id: 'p1', nome: 'Antigo', quantidade: 10 }, 'saida', 3, '', 7);
  assert.equal(writes[0].quantidade, 3); // 6 - 3, nunca o saldo pré-calculado 7
  const ui = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ui, /registrarMovimentacao\([^;]*novaQuantidade/);
});

test('ID da referência prevalece nos snapshots de produtos e movimentações', async () => {
  const { ouvirDados } = await importarAdaptadorFake();
  const recebidos = {};
  const cancelar = ouvirDados('fake-user', {
    aoReceberProdutos: (produtos) => { recebidos.produtos = produtos; },
    aoReceberMovimentos: (movimentos) => { recebidos.movimentos = movimentos; },
  });
  assert.deepEqual(recebidos.produtos, [{ id: 'products-real', nome: 'Mouse' }]);
  assert.deepEqual(recebidos.movimentos, [{ id: 'movements-real', nome: 'Mouse' }]);
  cancelar();
});

test('edição cadastral usa atualização que requer que o produto ainda exista', async () => {
  const { atualizarProduto } = await importarAdaptadorFake();
  assert.deepEqual(await atualizarProduto('fake-user', 'p1', { descricao: 'Descrição atualizada' }), {
    ref: { id: 'p1' },
    fields: { descricao: 'Descrição atualizada', atualizadoEm: 'SERVER_TIME' },
  });
});
