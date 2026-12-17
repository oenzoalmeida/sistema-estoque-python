// Testes das regras do Firestore (firestore.rules) contra o emulador local
// descartável, projeto "demo-*", nenhum acesso ao projeto de produção.
// Roda via: firebase emulators:exec --only firestore --project demo-oenzoa-estoque 'node tests/firestore.rules.test.mjs'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, updateDoc, runTransaction, serverTimestamp, increment, collection } from 'firebase/firestore';
import { movimentarEmTransacao } from '../web/movement-transaction.js';
import { LIMITE_ESTOQUE } from '../web/model.js';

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
  { tipo: 'entrada', quantidade: 1, motivo: 'reposição' }, { timestamp: serverTimestamp, increment })));

// auditoria v4 (item 05): variação de quantidade exige movimentação vinculada
// na mesma transação, e movimentação órfã (sem o vínculo de volta) é negada
await assertFails(setDoc(doc(alice, 'users/alice/movements/orfao'), { produtoId: 'p1', produtoNome: 'Mouse', tipo: 'entrada', quantidade: 2 }));
await assertFails(updateDoc(doc(alice, 'users/alice/products/p1'), { quantidade: 5 }));
// transação real do app (produto + movimentação juntos) continua passando
await assertSucceeds(runTransaction(alice, (tx) => movimentarEmTransacao(
  tx, doc(alice, 'users/alice/products/p1'), doc(collection(alice, 'users/alice/movements')),
  { tipo: 'entrada', quantidade: 2, motivo: 'reposição' }, { timestamp: serverTimestamp, increment })));
// movimentação criada pela transação é imutável: update e delete são negados
await assertFails(setDoc(doc(alice, 'users/alice/movements/m1'), { produtoId: 'p1', produtoNome: 'Mouse', tipo: 'saida', quantidade: 1 }));
await assertFails(deleteDoc(doc(alice, 'users/alice/movements/m1')));
// provedor fora da lista (item 09): nem 'custom' nem qualquer outro futuro acessa
await assertFails(getDoc(doc(testEnv.authenticatedContext('custom-provider', { firebase: { sign_in_provider: 'custom' } }).firestore(), 'users/alice/products/p1')));

// Fluxo normal da versão web: cadastro no limite, saída, edição e reposição.
const limiteRef = doc(alice, 'users/alice/products/no-limite');
const movimentos = collection(alice, 'users/alice/movements');
const saida = doc(movimentos);
const reposicao = doc(movimentos);
await assertSucceeds(setDoc(limiteRef, {
  ...produtoValido, quantidade: LIMITE_ESTOQUE, estoqueMinimo: LIMITE_ESTOQUE,
}));
assert.equal((await getDoc(limiteRef)).data().quantidade, LIMITE_ESTOQUE);
await assertSucceeds(runTransaction(alice, (tx) => movimentarEmTransacao(
  tx, limiteRef, saida, { tipo: 'saida', quantidade: 1, motivo: 'venda' }, { timestamp: serverTimestamp, increment })));
assert.equal((await getDoc(limiteRef)).data().quantidade, LIMITE_ESTOQUE - 1);
await assertSucceeds(updateDoc(limiteRef, { descricao: 'Edição cadastral', atualizadoEm: serverTimestamp() }));
assert.equal((await getDoc(limiteRef)).data().ultimoMovimentoId, saida.id);
await assertSucceeds(runTransaction(alice, (tx) => movimentarEmTransacao(
  tx, limiteRef, reposicao, { tipo: 'entrada', quantidade: 1, motivo: 'reposição' }, { timestamp: serverTimestamp, increment })));
const estoqueReposto = (await getDoc(limiteRef)).data();
assert.equal(estoqueReposto.quantidade, LIMITE_ESTOQUE);
assert.equal(estoqueReposto.ultimoMovimentoId, reposicao.id);
assert.equal((await getDoc(saida)).data().tipo, 'saida');
assert.equal((await getDoc(reposicao)).data().tipo, 'entrada');
await assertSucceeds(deleteDoc(limiteRef));
assert.equal((await getDoc(saida)).exists(), true);
assert.equal((await getDoc(reposicao)).exists(), true);

// ---- ambiente do proprietário (provedor 'password') ----
const pw = { firebase: { sign_in_provider: 'password' } };
const dono = testEnv.authenticatedContext('dono', pw).firestore();
const intruso = testEnv.authenticatedContext('intruso', pw).firestore();
await testEnv.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'owners/dono'), { mustChange: true });
});
// enquanto a senha temporária não foi trocada, dados ficam bloqueados
await assertFails(setDoc(doc(dono, 'users/dono/products/p1'), produtoValido));
await assertFails(getDoc(doc(dono, 'users/dono/products/p1')));
// conta por senha sem owners/{uid} (auto-cadastro) nunca acessa dados nem cria owners
await assertFails(setDoc(doc(intruso, 'users/intruso/products/p1'), produtoValido));
await assertFails(setDoc(doc(intruso, 'owners/intruso'), { mustChange: false }));
// dono não pode alterar outros campos nem o documento de outro
await assertFails(updateDoc(doc(dono, 'owners/dono'), { mustChange: false, admin: true }));
await assertFails(updateDoc(doc(intruso, 'owners/dono'), { mustChange: false }));
// troca feita: libera
await assertSucceeds(updateDoc(doc(dono, 'owners/dono'), { mustChange: false }));
await assertSucceeds(setDoc(doc(dono, 'users/dono/products/p1'), produtoValido));
await assertSucceeds(getDoc(doc(dono, 'users/dono/products/p1')));
// isolamento: visitante anônimo e outro dono não leem os dados do proprietário
await assertFails(getDoc(doc(testEnv.authenticatedContext('visitante', { firebase: { sign_in_provider: 'anonymous' } }).firestore(), 'users/dono/products/p1')));
await assertFails(getDoc(doc(intruso, 'users/dono/products/p1')));
// não volta a true nem apaga
await assertFails(updateDoc(doc(dono, 'owners/dono'), { mustChange: true }));
await assertFails(deleteDoc(doc(dono, 'owners/dono')));

await testEnv.cleanup();
console.log('firestore.rules: todas as verificações passaram no emulador');
