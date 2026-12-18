# StockOpt | Separação de pedidos

**Experimento acadêmico independente, desenvolvido em 15/12/2026.**

Quando vários pedidos chegam ao estoque, qual deve ser separado primeiro?
O laboratório compara atender por ordem de chegada com adiantar pedidos
urgentes. A referência é o tema de estruturas de dados levantado para 2025/2,
ainda não confirmado para a turma. O experimento não foi apresentado como
uma APS daquele semestre.

## Como funciona

Um único posto separa um pedido por vez, sem interromper o trabalho já iniciado.
Quando fica livre, ele escolhe entre os pedidos que já chegaram. A fila comum
usa `deque`, com retirada pela frente. A fila de prioridade usa `heapq`:
urgentes primeiro e, dentro da mesma classe, quem chegou primeiro. Chegadas
no mesmo minuto seguem a ordem de cadastro.

Cinco pedidos fictícios têm tempos de separação diferentes. A espera é o tempo
da chegada ao início da separação, sem contar a própria separação.

| Regra | Ordem | Espera média dos urgentes | Espera média dos normais | Último pedido pronto |
|---|---|---:|---:|---:|
| Ordem de chegada | A, B, C, D, E | 7,50 min | 3,67 min | minuto 15 |
| Prioridade | A, C, E, B, D | 1,00 min | 5,00 min | minuto 15 |

Nesse cenário, os urgentes começam mais cedo, os normais esperam mais e o
tempo total para concluir os cinco pedidos não muda. Com urgências contínuas,
pedidos comuns podem ficar para trás. O cenário não estima ganhos reais
e não leva em conta equipes, rotas ou disponibilidade de produtos.

## Rodar

Na raiz do repositório, com Python 3.10+ e sem instalar dependências:

```sh
python -m stockopt.expedicao
python -m unittest stockopt.test_expedicao -v
```

O laboratório não acessa o Firebase, não usa estoque real e não muda a loja
ou o [experimento de reposição](README.md).
