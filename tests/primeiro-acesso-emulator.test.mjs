// Auth e Firestore locais, sem acesso a contas, e-mails ou APIs reais.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, confirmPasswordReset, getAuth, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, verifyPasswordResetCode,
} from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { initializeApp as initializeAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { criarProprietario, reemitirProprietario } from '../scripts/criar-proprietario.mjs';

const projectId = 'demo-oenzoa-estoque';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const dbHost = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(authHost ?? '', /^127\.0\.0\.1:\d+$/);
assert.match(dbHost ?? '', /^127\.0\.0\.1:\d+$/);
const origin = `http://${authHost}`;
const app = initializeApp({ projectId, apiKey: 'local-emulator-fixture' });
const auth = getAuth(app);
connectAuthEmulator(auth, origin, { disableWarnings: true });
const db = getFirestore(app);
const [host, port] = dbHost.split(':');
connectFirestoreEmulator(db, host, Number(port));
const admin = initializeAdmin({ projectId });
const adminAuth = getAdminAuth(admin);
const adminDb = getAdminFirestore(admin);

async function definirPeloEmail(email, password) {
  await sendPasswordResetEmail(auth, email);
  const response = await fetch(`${origin}/emulator/v1/projects/${projectId}/oobCodes`);
  assert.ok(response.ok);
  const { oobCodes } = await response.json();
  const { oobCode } = oobCodes.find(code => code.email === email);
  assert.equal(await verifyPasswordResetCode(auth, oobCode), email);
  await confirmPasswordReset(auth, oobCode, password);
  await assert.rejects(verifyPasswordResetCode(auth, oobCode));
}

test('primeiro acesso gerenciado e reemissão no mesmo UID', async () => {
  try {
    const email = 'novo@example.test';
    const nova = 'SenhaFixtureNovaAa1!';
    const uid = await criarProprietario(adminAuth, adminDb, email);
    const perfil = adminDb.doc(`owners/${uid}`);
    assert.equal((await perfil.get()).data().mustChange, false);
    await assert.rejects(criarProprietario(adminAuth, adminDb, email));
    await assert.rejects(reemitirProprietario(adminAuth, adminDb, uid, email));
    await definirPeloEmail(email, nova);
    assert.equal((await signInWithEmailAndPassword(auth, email, nova)).user.uid, uid);
    assert.equal((await getDocFromServer(doc(db, `users/${uid}`))).exists(), false);
    await signOut(auth);

    const legadoEmail = 'legado@example.test';
    const antiga = 'SenhaFixtureLegadaAa1!';
    const novaLegada = 'SenhaFixtureLegadaNovaAa1!';
    const legado = await adminAuth.createUser({ email: legadoEmail, password: antiga });
    const legadoPerfil = adminDb.doc(`owners/${legado.uid}`);
    await legadoPerfil.set({ mustChange: true });
    const estoque = `users/${legado.uid}/products/fixture`;
    await adminDb.doc(estoque).set({ nome: 'Produto fictício' });
    await signInWithEmailAndPassword(auth, legadoEmail, antiga);
    await assert.rejects(getDocFromServer(doc(db, estoque)), { code: 'permission-denied' });
    await assert.rejects(reemitirProprietario(adminAuth, adminDb, legado.uid, 'diferente@example.test'));
    assert.equal(await reemitirProprietario(adminAuth, adminDb, legado.uid, legadoEmail), legado.uid);
    await assert.rejects(getDocFromServer(doc(db, estoque)), { code: 'permission-denied' });
    await signOut(auth);
    await assert.rejects(signInWithEmailAndPassword(auth, legadoEmail, antiga));
    const { authAfter } = (await legadoPerfil.get()).data();
    assert.ok(Number.isSafeInteger(authAfter));
    await definirPeloEmail(legadoEmail, novaLegada);
    // A autenticação no segundo de corte também é negada.
    const espera = (authAfter + 1) * 1000 - Date.now();
    if (espera > 0) await new Promise(resolve => setTimeout(resolve, espera + 100));
    assert.equal((await signInWithEmailAndPassword(auth, legadoEmail, novaLegada)).user.uid, legado.uid);
    assert.equal((await getDocFromServer(doc(db, estoque))).data().nome, 'Produto fictício');
  } finally {
    await deleteApp(app);
    await deleteAdmin(admin);
  }
});
