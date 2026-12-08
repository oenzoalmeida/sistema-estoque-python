import { aplicarMovimentacao, ValidacaoError } from './model.js';

/** Callback isolado do SDK para teste sem rede ou credenciais. */
export async function movimentarEmTransacao(transaction, produtoRef, movimentoRef,
  { tipo, quantidade, motivo }, timestamp) {
  const snapshot = await transaction.get(produtoRef);
  if (!snapshot.exists()) throw new ValidacaoError('Produto não encontrado.');
  const produto = snapshot.data();
  const novaQuantidade = aplicarMovimentacao(produto.quantidade, tipo, quantidade);
  // Auditoria v4 (item 05): as regras só aceitam a variação de quantidade se o
  // produto apontar para a movimentação criada na mesma transação.
  transaction.update(produtoRef, { quantidade: novaQuantidade, atualizadoEm: timestamp(), ultimoMovimentoId: movimentoRef.id });
  transaction.set(movimentoRef, {
    produtoId: produtoRef.id,
    produtoNome: produto.nome,
    tipo,
    quantidade,
    motivo: motivo?.trim() || '',
    criadoEm: timestamp(),
  });
  return novaQuantidade;
}
