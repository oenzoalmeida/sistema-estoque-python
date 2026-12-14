// Provisionamento administrativo. Nunca registra senhas ou códigos de recuperação.
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

class ProvisioningError extends Error {}

const senhaInicial = () => `${randomBytes(32).toString('base64url')}Aa1!`;

export async function criarProprietario(auth, db, email) {
  // createUser recusa um e-mail já cadastrado, sem redefinir a conta existente.
  // Se o Firestore falhar, o usuário permanece desativado.
  const user = await auth.createUser({ email, password: senhaInicial(), disabled: true });
  await db.doc(`owners/${user.uid}`).create({ mustChange: false });
  await auth.updateUser(user.uid, { disabled: false });
  return user.uid;
}

export async function reemitirProprietario(auth, db, uid, email) {
  const ref = db.doc(`owners/${uid}`);
  const perfil = (await ref.get()).data();
  const user = await auth.getUser(uid);
  const identidadeCorreta = (u) => u.email?.toLowerCase() === email.toLowerCase()
    && u.providerData.length === 1 && u.providerData[0].providerId === 'password';
  if (perfil?.mustChange !== true || !identidadeCorreta(user)
      || (user.disabled && perfil.preparoAcesso !== true)) {
    throw new ProvisioningError('Só é possível reemitir acesso legado pendente, não suspenso e com e-mail conferido.');
  }

  // Só usar com as novas regras já publicadas. Se o processo parar, o perfil
  // permanece bloqueado e o marcador permite retomar a mesma conta.
  await ref.update({ preparoAcesso: true });
  const desativado = await auth.updateUser(uid, { disabled: true });
  if (!identidadeCorreta(desativado)) throw new ProvisioningError('Identidade alterada; mantenha a conta bloqueada.');
  await auth.updateUser(uid, { password: senhaInicial() });
  await auth.revokeRefreshTokens(uid);
  const revogadoEm = (await auth.getUser(uid)).tokensValidAfterTime;
  const authAfter = Date.parse(revogadoEm) / 1000;
  if (!Number.isSafeInteger(authAfter) || authAfter <= 0) {
    throw new ProvisioningError('O Firebase não informou o corte das sessões antigas; acesso continua bloqueado.');
  }

  await auth.updateUser(uid, { disabled: false });
  // Auth_time indica frescor da sessão, não prova de troca de senha. A
  // credencial que permite login agora só pode ser definida pelo fluxo do Auth.
  await ref.update({ mustChange: false, authAfter, preparoAcesso: false });
  return uid;
}

async function main() {
  const { parseArgs } = await import('node:util');
  const { values } = parseArgs({
    options: {
      projeto: { type: 'string' },
      email: { type: 'string' },
      reemitir: { type: 'string' },
      'regras-publicadas': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
    },
  });
  const { projeto: projectId, email, reemitir } = values;
  if (!projectId || !email || !email.includes('@') || reemitir === '') {
    throw new ProvisioningError('Informe --projeto e --email. Para acesso legado: acrescente --reemitir UID.');
  }
  if (reemitir && !values['regras-publicadas'] && !values['dry-run']) {
    throw new ProvisioningError('Confirme que as novas regras estão ativas com --regras-publicadas antes de reemitir.');
  }
  if (values['dry-run']) {
    console.log('dry-run: nenhuma conta alterada e nenhum e-mail enviado.');
    return;
  }
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ credential: applicationDefault(), projectId });
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (reemitir) await reemitirProprietario(auth, db, reemitir, email);
  else await criarProprietario(auth, db, email);
  console.log('Conta preparada. No Firebase Auth, envie a redefinição ao e-mail cadastrado. Nenhuma senha foi gerada para entrega.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch(err => {
    console.error('Não foi possível concluir. Confira a operação no Firebase Auth e no Firestore antes de repetir.',
      err instanceof ProvisioningError ? err.message : err.code || 'erro inesperado');
    process.exitCode = 1;
  });
}
