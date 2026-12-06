// Cria (ou redefine) a conta do proprietário com senha temporária e troca obrigatória.
// Uso (somente com credencial de serviço do projeto, fora do repositório):
//   GOOGLE_APPLICATION_CREDENTIALS=/caminho/sa.json node scripts/criar-proprietario.mjs \
//     --email central.homologacao@outlook.com --saida /caminho/senha-temporaria.txt [--dry-run]
// A senha temporária é gerada aqui (crypto), gravada só no arquivo de saída (modo 0600)
// e nunca impressa. Entregue-a pelo cofre e apague o arquivo.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

export function gerarSenhaTemporaria() {
  const base = randomBytes(18).toString('base64url');
  return `${base}Aa1`;
}

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => {
  if (v.startsWith('--')) acc.push([v.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? true : all[i + 1]]);
  return acc;
}, []));

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!args.email || !args.saida) { console.error('Informe --email e --saida.'); process.exit(2); }
  const senha = gerarSenhaTemporaria();
  if (args['dry-run']) { console.log('dry-run: nada foi criado.'); process.exit(0); }
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  initializeApp({ credential: applicationDefault() });
  const auth = getAuth();
  let user;
  try { user = await auth.getUserByEmail(args.email); await auth.updateUser(user.uid, { password: senha }); }
  catch { user = await auth.createUser({ email: args.email, password: senha, emailVerified: false }); }
  await auth.revokeRefreshTokens(user.uid);
  await getFirestore().doc(`owners/${user.uid}`).set({ mustChange: true, criadoEm: FieldValue.serverTimestamp() });
  writeFileSync(args.saida, senha, { mode: 0o600 });
  console.log('Proprietário pronto; senha temporária gravada no arquivo de saída.');
}
