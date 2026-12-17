import { aplicarMovimentacao, ValidacaoError } from './model.js';

/** Callback isolado do SDK para teste sem rede ou credenciais. */
export async function movimentarEmTransacao(transaction, produtoRef, movimentoRef,
  { tipo, quantidade, motivo }, { timestamp, increment }) {
  const snapshot = await transaction.get(produtoRef);
  if (!snapshot.exists()) throw new ValidacaoError('Produto não encontrado.');
  const produto = snapshot.data();
  const novaQuantidade = aplicarMovimentacao(produto.quantidade, tipo, quantidade);
  // Use o delta no commit. A transação ainda relê e valida o saldo, mas a
  // regra avalia a variação real sobre o saldo mais recente em uma retentativa.
  transaction.update(produtoRef, {
    quantidade: increment(tipo === 'entrada' ? quantidade : -quantidade),
    atualizadoEm: timestamp(),
    ultimoMovimentoId: movimentoRef.id,
  });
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
