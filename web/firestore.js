/**
 * Camada de acesso ao Firestore (SDK modular via CDN).
 * Modelo de dados (documentado também no README):
 *
 *   users/{uid}/products/{id}
 *     nome: string, descricao: string, categoria: string,
 *     quantidade: int >= 0, estoqueMinimo: int >= 0, preco: number >= 0,
 *     criadoEm: Timestamp, atualizadoEm: Timestamp
 *
 *   users/{uid}/movements/{id}
 *     produtoId: string, produtoNome: string (denormalizado: histórico
 *     sobrevive à exclusão do produto), tipo: 'entrada' | 'saida',
 *     quantidade: int > 0, motivo: string, criadoEm: Timestamp
 *
 * Segurança: regras do Firestore (firestore.rules) restringem tudo a
 * request.auth.uid == uid, cada visitante anônimo da demo vê só o
 * próprio estoque.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, signInAnonymously, signInWithEmailAndPassword, signOut,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider,
  sendPasswordResetEmail, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, collection, doc, addDoc, deleteDoc,
  getDocs, getDoc, updateDoc, onSnapshot, query, orderBy, serverTimestamp, increment, runTransaction,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  initializeAppCheck, ReCaptchaEnterpriseProvider,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js';

import { movimentarEmTransacao } from './movement-transaction.js';

const firebaseConfig = {
  apiKey: 'AIzaSyBYOf5-XhZ698ZOh-JuewracA30tLWSn-g',
  authDomain: 'oenzoa-estoque.firebaseapp.com',
  projectId: 'oenzoa-estoque',
  storageBucket: 'oenzoa-estoque.firebasestorage.app',
  messagingSenderId: '134723029814',
  appId: '1:134723029814:web:0c65923463ec9f0b4d8197',
};

const app = initializeApp(firebaseConfig);

// App Check com reCAPTCHA Enterprise (Fraud Defense): atesta que as
// requisições vêm da demo legítima, mitigando abuso de cota por bots
// (item 14 da auditoria v4). A chave de site é pública por natureza;
// o segredo correspondente fica só no console Firebase, nunca aqui.
// Registrar o provedor no console NÃO ativa a obrigatoriedade: a
// enforcement por API só é ligada manualmente depois da validação.
initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider('6Lf-a0IuAAAAANy1QVB3Cd6MqzcLdJEdD3qNt7Ni'),
  isTokenAutoRefreshEnabled: true,
});

const auth = getAuth(app);
const db = getFirestore(app);

/** Autentica anonimamente e devolve o uid (chamado uma vez no boot). */
export async function iniciarAutenticacao() {
  const atual = auth.currentUser;
  if (atual) return atual.uid;
  const cred = await signInAnonymously(auth);
  return cred.user.uid;
}

function produtosRef(uid) {
  return collection(db, 'users', uid, 'products');
}

function movimentosRef(uid) {
  return collection(db, 'users', uid, 'movements');
}

/** Inscreve listeners em tempo real para produtos e movimentações. */
export function ouvirDados(uid, { aoReceberProdutos, aoReceberMovimentos, aoErro }) {
  const qProd = query(produtosRef(uid), orderBy('criadoEm', 'asc'));
  const qMov = query(movimentosRef(uid), orderBy('criadoEm', 'desc'));

  const unsubscribeP = onSnapshot(
    qProd,
    (snap) => aoReceberProdutos(snap.docs.map((d) => ({ ...d.data(), id: d.id }))),
    aoErro,
  );
  const unsubscribeM = onSnapshot(
    qMov,
    (snap) => aoReceberMovimentos(snap.docs.map((d) => ({ ...d.data(), id: d.id }))),
    aoErro,
  );
  return () => { unsubscribeP(); unsubscribeM(); };
}

export async function criarProduto(uid, dados) {
  return addDoc(produtosRef(uid), { ...dados, criadoEm: serverTimestamp(), atualizadoEm: serverTimestamp() });
}

export async function atualizarProduto(uid, id, dados) {
  return updateDoc(doc(db, 'users', uid, 'products', id), { ...dados, atualizadoEm: serverTimestamp() });
}

/** Lê o saldo no servidor e grava produto/histórico atomicamente, com retry do SDK. */
export async function registrarMovimentacao(uid, produto, tipo, quantidade, motivo) {
  const produtoRef = doc(db, 'users', uid, 'products', produto.id);
  // Gerar a referência fora do callback evita IDs diferentes em cada retry.
  const movimentoRef = doc(movimentosRef(uid));
  return runTransaction(db, (transaction) => movimentarEmTransacao(
    transaction, produtoRef, movimentoRef, { tipo, quantidade, motivo }, { timestamp: serverTimestamp, increment },
  ));
}

/** Exclui o produto. O histórico permanece (produtoNome denormalizado). */
export async function excluirProduto(uid, id) {
  return deleteDoc(doc(db, 'users', uid, 'products', id));
}

// ---------- ambiente do proprietário (e-mail e senha) ----------

/** Espera o SDK restaurar a sessão e devolve o usuário atual (ou null). */
export function usuarioAtual() {
  return new Promise((resolve) => {
    const cancelar = onAuthStateChanged(auth, (u) => { cancelar(); resolve(u); });
  });
}

/** Login do proprietário. Nunca cria conta: só entra em conta existente. */
export async function entrarProprietario(email, senha) {
  const cred = await signInWithEmailAndPassword(auth, email, senha);
  return cred.user;
}

export async function sairProprietario() {
  await signOut(auth);
}

/** Lê owners/{uid}. Devolve null se a conta não é de proprietário. */
export async function lerPerfilProprietario(uid) {
  const snap = await getDoc(doc(db, 'owners', uid));
  return snap.exists() ? snap.data() : null;
}

/** Troca a senha (exige a senha atual) e libera o acesso aos dados. */
export async function trocarSenhaProprietario(senhaAtual, novaSenha) {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Sessão inválida.');
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, senhaAtual));
  await updatePassword(user, novaSenha);
  await updateDoc(doc(db, 'owners', user.uid), { mustChange: false, trocadaEm: serverTimestamp() });
}

/** Recuperação: Firebase envia o e-mail; resposta neutra, sem revelar se a conta existe. */
export async function recuperarSenha(email) {
  try { await sendPasswordResetEmail(auth, email); } catch (e) { console.warn(e.code); }
}
