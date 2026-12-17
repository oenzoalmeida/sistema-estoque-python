/**
 * Motor do Sistema de Estoque, port das regras do main.py (Python).
 * Puro, sem DOM e sem Firestore, para facilitar testes.
 *
 * Regras herdadas da versão acadêmica:
 * - quantidade de movimentação precisa ser maior que zero
 * - saída não pode exceder o estoque (nunca fica negativo)
 * - produto não pode ter nome duplicado
 * - quantidade, estoque mínimo e preço não podem ser negativos
 * - valor em estoque = quantidade × preço
 */

// Mesmo limite operacional de firestore.rules.
export const LIMITE_ESTOQUE = 1_000_000;
const LIMITE_ROTULO = LIMITE_ESTOQUE.toLocaleString('pt-BR');

function quantidadeLimitada(valor, minimo = 0) {
  return Number.isSafeInteger(valor) && valor >= minimo && valor <= LIMITE_ESTOQUE;
}

export class QuantidadeInvalidaError extends Error {
  constructor(msg = `A quantidade deve ser um número inteiro entre 1 e ${LIMITE_ROTULO}.`) {
    super(msg);
    this.name = 'QuantidadeInvalidaError';
  }
}

export class EstoqueInsuficienteError extends Error {
  constructor(disponivel) {
    super(`Estoque insuficiente. Disponível: ${disponivel}.`);
    this.name = 'EstoqueInsuficienteError';
    this.disponivel = disponivel;
  }
}

export class ValidacaoError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'ValidacaoError';
  }
}

/** Situação do produto em relação ao estoque mínimo. */
export function situacaoDo(produto) {
  if (produto.quantidade === 0) return 'zerado';
  if (produto.quantidade < produto.estoqueMinimo) return 'baixo';
  return 'normal';
}

export const SITUACAO_ROTULO = {
  normal: 'Normal',
  baixo: 'Estoque baixo',
  zerado: 'Sem estoque',
};

/** Valida os dados de um produto no cadastro/edição. Lança ValidacaoError. */
export function validarProduto({ nome, quantidade, estoqueMinimo, preco }) {
  if (!nome || !nome.trim()) throw new ValidacaoError('Informe o nome do produto.');
  if (!quantidadeLimitada(quantidade)) {
    throw new ValidacaoError(`A quantidade deve ser um número inteiro entre 0 e ${LIMITE_ROTULO}.`);
  }
  if (!quantidadeLimitada(estoqueMinimo)) {
    throw new ValidacaoError(`O estoque mínimo deve ser um número inteiro entre 0 e ${LIMITE_ROTULO}.`);
  }
  if (!Number.isFinite(preco) || preco < 0) {
    throw new ValidacaoError('Preço não pode ser negativo.');
  }
}

/** Aplica entrada ou saída sobre a quantidade atual. Puro: retorna a nova quantidade. */
export function aplicarMovimentacao(quantidadeAtual, tipo, quantidade) {
  if (!quantidadeLimitada(quantidade, 1)) throw new QuantidadeInvalidaError();
  if (!Number.isSafeInteger(quantidadeAtual) || quantidadeAtual < 0) {
    throw new ValidacaoError('O saldo registrado é inválido.');
  }
  if (tipo !== 'entrada' && tipo !== 'saida') throw new ValidacaoError('Tipo de movimentação inválido.');
  if (tipo === 'saida' && quantidade > quantidadeAtual) throw new EstoqueInsuficienteError(quantidadeAtual);

  const saldo = tipo === 'entrada' ? quantidadeAtual + quantidade : quantidadeAtual - quantidade;
  if (!quantidadeLimitada(saldo)) {
    throw new ValidacaoError(`O saldo final não pode ultrapassar ${LIMITE_ROTULO} unidades.`);
  }
  return saldo;
}

/** Formata um texto de movimentação para o histórico. */
export function descreverMovimentacao({ tipo, produtoNome, quantidade, motivo }) {
  const verbo = tipo === 'entrada' ? 'Entrada' : 'Saída';
  return motivo && motivo.trim()
    ? `${verbo} de ${quantidade} × ${produtoNome} — ${motivo.trim()}`
    : `${verbo} de ${quantidade} × ${produtoNome}`;
}

/** Busca por nome (contém, case-insensitive) + filtros por categoria e situação. */
export function filtrar(produtos, { busca = '', categoria = '', situacao = '' } = {}) {
  const termo = busca.trim().toLowerCase();
  return produtos.filter((p) => {
    if (termo && !p.nome.toLowerCase().includes(termo)) return false;
    if (categoria && p.categoria !== categoria) return false;
    if (situacao && situacaoDo(p) !== situacao) return false;
    return true;
  });
}

/** Categorias distintas e ordenadas. */
export function categoriasDe(produtos) {
  return [...new Set(produtos.map((p) => p.categoria).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );
}

/** Agregados do dashboard. */
export function dashboard(produtos, movimentacoes = []) {
  const totalProdutos = produtos.length;
  const quantidadeTotal = produtos.reduce((s, p) => s + p.quantidade, 0);
  const valorTotal = produtos.reduce((s, p) => s + p.quantidade * (p.preco || 0), 0);
  const baixos = produtos.filter((p) => situacaoDo(p) === 'baixo');
  const zerados = produtos.filter((p) => situacaoDo(p) === 'zerado');
  return {
    totalProdutos,
    quantidadeTotal,
    valorTotal,
    estoqueBaixo: baixos.length,
    semEstoque: zerados.length,
    listaBaixos: baixos.map((p) => p.nome),
    listaZerados: zerados.map((p) => p.nome),
    movimentacoesRecentes: [...movimentacoes].slice(0, 8),
  };
}

/** Formata preço em BRL. */
/** Formata número para CSV pt-BR (vírgula decimal, sem símbolo de moeda). */
function numeroCsv(valor) {
  return Number(valor || 0).toFixed(2).replace('.', ',');
}

/** Escapa um campo de CSV separado por ponto e vírgula. */
function csvCampo(valor) {
  const texto = String(valor ?? '');
  return /[;"\n]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
}

/**
 * CSV simples dos produtos (exportação da demo): uma linha por produto com
 * situação calculada pelas mesmas regras da tela. Separador ';' e decimais
 * com vírgula, como se lê em pt-BR.
 */
export function gerarCsvProdutos(produtos) {
  const linhas = ['produto;categoria;quantidade;estoque_minimo;preco_unitario;valor_total;situacao'];
  for (const p of produtos) {
    linhas.push([
      csvCampo(p.nome),
      csvCampo(p.categoria || ''),
      p.quantidade ?? 0,
      p.estoqueMinimo ?? 0,
      numeroCsv(p.preco),
      numeroCsv((p.quantidade || 0) * (p.preco || 0)),
      SITUACAO_ROTULO[situacaoDo(p)],
    ].join(';'));
  }
  return linhas.join('\n') + '\n';
}

export function formatarMoeda(valor) {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Valida a nova senha: 12+ caracteres, letra e número, diferente da atual. */
export function senhaNovaValida(nova, atual) {
  if (typeof nova !== 'string' || nova.length < 12) return 'A nova senha precisa ter 12 caracteres ou mais.';
  if (!/[A-Za-z]/.test(nova) || !/\d/.test(nova)) return 'Use letras e números.';
  if (nova === atual) return 'A nova senha precisa ser diferente da temporária.';
  return null;
}

