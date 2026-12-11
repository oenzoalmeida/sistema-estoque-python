// Testes das regras do Firestore (firestore.rules) contra o emulador local
// descartável, projeto "demo-*", nenhum acesso ao projeto de produção.
// Roda via: firebase emulators:exec --only firestore --project demo-oenzoa-estoque 'node tests/firestore.rules.test.mjs'
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, updateDoc, runTransaction, serverTimestamp, collection } from 'firebase/firestore';
import { movimentarEmTransacao } from '../web/movement-transaction.js';

const rules = readFileSync('firestore.rules', 'utf8');
const testEnv = await initializeTestEnvironment({
  projectId: 'demo-oenzoa-estoque-rules',
  firestore: { rules },
});

const demo = { firebase: { sign_in_provider: 'anonymous' } };
const alice = testEnv.authenticatedContext('alice', demo).firestore();
const bob = testEnv.authenticatedContext('bob', demo).firestore();
const anon = testEnv.unauthenticatedContext().firestore();

const produtoValido = { nome: 'Mouse', descricao: '', categoria: 'Periféricos', quantidade: 3, estoqueMinimo: 1, preco: 99.9, criadoEm: serverTimestamp(), atualizadoEm: serverTimestamp() };

// dono cria e lê produto válido no próprio espaço
await assertSucceeds(setDoc(doc(alice, 'users/alice/products/p1'), produtoValido));
await assertSucceeds(getDoc(doc(alice, 'users/alice/products/p1')));
// outro usuário autenticado não lê o estoque alheio
await assertFails(getDoc(doc(bob, 'users/alice/products/p1')));
// anônimo não lê nada
await assertFails(getDoc(doc(anon, 'users/alice/products/p1')));
// validação de campos: quantidade negativa é barrada
await assertFails(setDoc(doc(alice, 'users/alice/products/p2'), { ...produtoValido, quantidade: -1 }));
// O formato oficial não tem campo 'id'; o identificador é a referência.
await assertFails(setDoc(doc(alice, 'users/alice/products/p2'), { ...produtoValido, id: 'identificador-cadastral' }));
await assertFails(updateDoc(doc(alice, 'users/alice/products/p1'), { id: 'identificador-cadastral' }));
await assertSucceeds(updateDoc(doc(alice, 'users/alice/products/p1'), { descricao: 'Edição cadastral', atualizadoEm: serverTimestamp() }));
// Dados anteriores às regras novas continuam operáveis, sem alterar o campo antigo.
const caminhoLegado = 'users/alice/products/produto-legado';
const refLegado = doc(alice, caminhoLegado);
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), caminhoLegado), { ...produtoValido, id: 'id-cadastral-antigo' });
});
await assertSucceeds(updateDoc(refLegado, { descricao: 'Edição de produto legado', atualizadoEm: serverTimestamp() }));
await assertFails(updateDoc(refLegado, { id: 'nova-referencia-cadastral' }));
await assertSucceeds(runTransaction(alice, (tx) => movimentarEmTransacao(
  tx, refLegado, doc(collection(alice, 'users/alice/movements')),
  { tipo: 'entrada', quantidade: 1, motivo: 'reposição' }, () => serverTimestamp())));

// auditoria v4 (item 05): variação de quantidade exige movimentação vinculada
// na mesma transação, e movimentação órfã (sem o vínculo de volta) é negada
await assertFails(setDoc(doc(alice, 'users/alice/movements/orfao'), { produtoId: 'p1', produtoNome: 'Mouse', tipo: 'entrada', quantidade: 2 }));
await assertFails(updateDoc(doc(alice, 'users/alice/products/p1'), { quantidade: 5 }));
// transação real do app (produto + movimentação juntos) continua passando
await assertSucceeds(runTransaction(alice, (tx) => movimentarEmTransacao(
  tx, doc(alice, 'users/alice/products/p1'), doc(collection(alice, 'users/alice/movements')),
  { tipo: 'entrada', quantidade: 2, motivo: 'reposição' }, () => serverTimestamp())));
// movimentação criada pela transação é imutável: update e delete são negados
await assertFails(setDoc(doc(alice, 'users/alice/movements/m1'), { produtoId: 'p1', produtoNome: 'Mouse', tipo: 'saida', quantidade: 1 }));
await assertFails(deleteDoc(doc(alice, 'users/alice/movements/m1')));
// provedor fora da lista (item 09): nem 'custom' nem qualquer outro futuro acessa
await assertFails(getDoc(doc(testEnv.authenticatedContext('custom-provider', { firebase: { sign_in_provider: 'custom' } }).firestore(), 'users/alice/products/p1')));

// ---- ambiente do proprietário (provedor 'password') ----
const pw = { firebase: { sign_in_provider: 'password' } };
const dono = testEnv.authenticatedContext('dono', pw).firestore();
const intruso = testEnv.authenticatedContext('intruso', pw).firestore();
const sessaoDe = (auth_time) => testEnv.authenticatedContext('dono', { ...pw, auth_time }).firestore();
const perfil = doc(dono, 'owners/dono');
const produtoDono = (db) => doc(db, 'users/dono/products/p1');
const alterarComoAdmin = (dados) => testEnv.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'owners/dono'), dados);
});

await alterarComoAdmin({ mustChange: true });
await assertSucceeds(getDoc(perfil));
await assertFails(getDoc(doc(intruso, 'owners/dono')));
await assertFails(setDoc(produtoDono(dono), produtoValido));
await assertFails(getDoc(produtoDono(dono)));
await assertFails(setDoc(doc(intruso, 'users/intruso/products/p1'), produtoValido));
await assertFails(setDoc(doc(intruso, 'owners/intruso'), { mustChange: false }));
await assertFails(updateDoc(perfil, { mustChange: false }));
await assertFails(updateDoc(doc(intruso, 'owners/dono'), { mustChange: false }));

// Contas ativas já existentes continuam em funcionamento, sem migração.
await alterarComoAdmin({ mustChange: false });
await assertSucceeds(setDoc(produtoDono(dono), produtoValido));
await assertSucceeds(getDoc(produtoDono(dono)));
await assertFails(getDoc(produtoDono(intruso)));
await assertFails(getDoc(produtoDono(testEnv.authenticatedContext('visitante', demo).firestore())));
await assertFails(getDoc(produtoDono(testEnv.authenticatedContext('dono', { firebase: { sign_in_provider: 'google.com' } }).firestore())));

// Para reemissão, a sessão do segundo de corte e as anteriores não liberam o estoque.
const corte = 1700000000;
await alterarComoAdmin({ mustChange: false, authAfter: corte });
await assertFails(getDoc(produtoDono(sessaoDe(corte - 1))));
await assertFails(getDoc(produtoDono(sessaoDe(corte))));
await assertSucceeds(getDoc(produtoDono(sessaoDe(corte + 1))));
await assertFails(updateDoc(doc(sessaoDe(corte + 1), 'owners/dono'), { authAfter: 0 }));
await assertFails(deleteDoc(doc(sessaoDe(corte + 1), 'owners/dono')));

await testEnv.cleanup();
console.log('Testes de isolamento, estoque e acesso de proprietários passaram no emulador.');
