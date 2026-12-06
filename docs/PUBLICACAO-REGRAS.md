# Publicação das regras do Firestore

As regras ficam em `firestore.rules` e são publicadas pelo workflow manual **Publicar regras do Firestore** (aba Actions, Run workflow, ramo `main`).

Ordem do workflow, que não muda:

1. Exporta as regras ativas e guarda como artefato `regras-ativas-antes-da-publicacao` (90 dias). O log mostra a diferença entre o que está no ar e o repositório.
2. Roda os testes de permissão e isolamento no Emulator descartável.
3. Só se tudo passar, publica `firestore.rules`.
4. Confere que as regras ativas ficaram idênticas ao arquivo do repositório.

Se qualquer etapa falhar antes da publicação, nada muda no ar. Os dados do Firestore não são tocados, só as regras.

## Rollback

1. Baixe o artefato `regras-ativas-antes-da-publicacao` da execução que publicou.
2. Em um PR, restaure o conteúdo desse arquivo em `firestore.rules` (ou use `git revert` do commit que alterou as regras).
3. Depois do merge, rode o workflow de novo. Ele testa e publica a versão anterior.

O workflow `deploy-firebase.yml` publica somente o Hosting e não altera as regras.
