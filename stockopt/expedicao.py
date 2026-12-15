"""Simulação didática da separação de pedidos em um único posto."""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import heapq
from statistics import mean


@dataclass(frozen=True)
class Pedido:
    codigo: str
    chegada: int
    duracao: int
    urgente: bool = False

    def __post_init__(self) -> None:
        if not isinstance(self.codigo, str) or not self.codigo.strip():
            raise ValueError("O pedido precisa de um código.")
        if type(self.chegada) is not int or self.chegada < 0:
            raise ValueError("A chegada deve ser um minuto inteiro não negativo.")
        if type(self.duracao) is not int or self.duracao <= 0:
            raise ValueError("A duração deve ser um número inteiro positivo.")
        if type(self.urgente) is not bool:
            raise ValueError("A urgência deve ser verdadeira ou falsa.")


@dataclass(frozen=True)
class Separacao:
    pedido: Pedido
    inicio: int
    fim: int

    @property
    def espera(self) -> int:
        return self.inicio - self.pedido.chegada


def simular(pedidos: list[Pedido], politica: str) -> list[Separacao]:
    if politica not in ("chegada", "prioridade"):
        raise ValueError("Política inválida. Use chegada ou prioridade.")
    if len({p.codigo for p in pedidos}) != len(pedidos):
        raise ValueError("Os códigos precisam ser únicos.")

    entradas = sorted(enumerate(pedidos), key=lambda item: (item[1].chegada, item[0]))
    fila: deque[Pedido] = deque()
    prioridade: list[tuple[bool, int, Pedido]] = []
    cursor = tempo = 0
    resultado = []

    while cursor < len(entradas) or fila or prioridade:
        if not fila and not prioridade:
            tempo = max(tempo, entradas[cursor][1].chegada)
        while cursor < len(entradas) and entradas[cursor][1].chegada <= tempo:
            _, pedido = entradas[cursor]
            if politica == "chegada":
                fila.append(pedido)
            else:
                # A posição única preserva a ordem de chegada dentro da classe.
                heapq.heappush(prioridade, (not pedido.urgente, cursor, pedido))
            cursor += 1

        pedido = fila.popleft() if politica == "chegada" else heapq.heappop(prioridade)[2]
        resultado.append(Separacao(pedido, tempo, tempo + pedido.duracao))
        tempo += pedido.duracao

    return resultado


def espera_media(separacoes: list[Separacao], urgente: bool) -> float | None:
    tempos = [s.espera for s in separacoes if s.pedido.urgente == urgente]
    return mean(tempos) if tempos else None


CENARIO = (
    Pedido("A", 0, 4), Pedido("B", 1, 5), Pedido("C", 2, 2, True),
    Pedido("D", 3, 3), Pedido("E", 6, 1, True),
)


def main() -> None:
    for politica in ("chegada", "prioridade"):
        resultado = simular(list(CENARIO), politica)
        print(f"Fila por {politica}")
        print("Pedido | Classe  | Chegada | Início | Fim | Espera (min)")
        for s in resultado:
            p = s.pedido
            classe = "urgente" if p.urgente else "normal"
            print(f"{p.codigo:6} | {classe:7} | {p.chegada:7} | {s.inicio:6} | {s.fim:3} | {s.espera}")
        for grupo, urgente in (("Normais", False), ("Urgentes", True)):
            media = espera_media(resultado, urgente)
            if media is not None:
                print(f"{grupo}: espera média de {media:.2f} min".replace(".", ","))
        print()


if __name__ == "__main__":
    main()
