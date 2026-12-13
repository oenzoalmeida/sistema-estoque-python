# StockOpt | Simulação de reposição

Experimento separado do sistema de estoque. Compara dois pontos de reposição para um produto. O alerta de estoque baixo existente continua intacto. As movimentações do sistema registram saídas atendidas e não permitem medir, por si só, a demanda que não foi atendida.

## Regra

1. Receber os pedidos agendados no início do dia.
2. Atender o que o saldo permite. A demanda restante vira venda perdida; não é acumulada.
3. No fim do dia, comparar o saldo em mãos mais o total a receber com o ponto de reposição. Se a posição for menor ou igual ao ponto, fazer um pedido de lote fixo. No máximo um pedido por dia. O lote chega no início do dia de pedido mais o prazo.

## Executar

Python 3.10 ou superior, sem dependências externas. Da raiz do repositório:

```bash
python -m stockopt --scenario steady
python -m stockopt --scenario bursty --trace
python -m unittest discover -s stockopt -v
```

Parâmetros iniciais: 5 unidades, lotes de 6, prazo de 2 dias, pontos de reposição 2 e 4. É possível ajustá-los com `--initial`, `--lot`, `--lead-days` e `--thresholds A B`. A opção `--trace` inclui as observações dia a dia.

## Resultados

| Demanda de 6 dias | Ponto | Unidades perdidas | Saldo médio no fechamento | Unidades a receber no fim |
|---|---:|---:|---:|---:|
| Constante | 2 | 1 | 1,67 | 6 |
| Constante | 4 | 0 | 3,00 | 0 |
| Com picos | 2 | 3 | 1,50 | 0 |
| Com picos | 4 | 3 | 2,17 | 0 |

O ponto 4 evitou uma perda na série constante ao custo de mais estoque médio. Na série com picos, aumentou o saldo médio e reduziu os dias com falta de três para dois, mas as unidades perdidas ficaram iguais. Não há vencedor universal. São cenários sintéticos e curtos; não estimam custos, nível de serviço de longo prazo ou economia real. O modelo não inclui atrasos aleatórios, validade, devoluções, restrições de fornecedor ou transferência entre unidades.
