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


## Pré-verificação do limite de estoque

A versão web e estas regras limitam o saldo e o estoque mínimo a 1.000.000 de
unidades por produto e cada movimento a 1.000.000 de unidades. O saldo e o
histórico da movimentação são gravados no mesmo commit.

Antes de aprovar uma publicação, confira se nenhum cadastro existente precisa
de saldo ou estoque mínimo acima do limite. Publique primeiro a interface
que envia a variação como incremento atômico. Aguarde a expiração do cache
e peça que sessões abertas recarreguem antes de publicar as regras novas. Cadastros fora do limite
não são alterados automaticamente, mas podem ter gravações recusadas.
Registre a verificação e a decisão sobre eventuais exceções sem exportar
dados de clientes para o repositório. Esta atualização não modifica a
versão Python de terminal.
