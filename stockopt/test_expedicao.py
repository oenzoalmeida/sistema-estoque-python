import unittest

from stockopt.expedicao import CENARIO, Pedido, espera_media, simular


class ExpedicaoTest(unittest.TestCase):
    def test_ordem_por_chegada(self):
        r = simular(list(CENARIO), "chegada")
        self.assertEqual([x.pedido.codigo for x in r], list("ABCDE"))
        self.assertEqual([x.espera for x in r], [0, 3, 7, 8, 8])

    def test_prioridade_e_empate_no_minuto_da_liberacao(self):
        r = simular(list(CENARIO), "prioridade")
        self.assertEqual([x.pedido.codigo for x in r], list("ACEBD"))
        self.assertEqual([x.espera for x in r], [0, 2, 0, 6, 9])

    def test_media_por_classe(self):
        r = simular(list(CENARIO), "prioridade")
        self.assertEqual(espera_media(r, True), 1)
        self.assertEqual(espera_media(r, False), 5)

    def test_apenas_pedidos_que_ja_chegaram(self):
        r = simular([Pedido("A", 0, 1), Pedido("B", 10, 2, True)], "prioridade")
        self.assertEqual([x.inicio for x in r], [0, 10])

    def test_empate_estavel_na_mesma_classe(self):
        pedidos = [Pedido("Z", 0, 2, True), Pedido("A", 0, 1, True)]
        self.assertEqual([x.pedido.codigo for x in simular(pedidos, "prioridade")], ["Z", "A"])

    def test_lista_fora_da_ordem(self):
        pedidos = [Pedido("A", 2, 1), Pedido("B", 1, 1)]
        for politica in ("chegada", "prioridade"):
            self.assertEqual(simular(pedidos, politica)[0].pedido.codigo, "B")

    def test_lista_vazia_e_grupo_ausente(self):
        self.assertEqual(simular([], "chegada"), [])
        self.assertEqual(simular([], "prioridade"), [])
        self.assertIsNone(espera_media([], True))

    def test_rejeita_duplicatas_e_politica_desconhecida(self):
        with self.assertRaises(ValueError):
            simular([Pedido("A", 0, 1), Pedido("A", 3, 1)], "chegada")
        with self.assertRaises(ValueError):
            simular([], "aleatória")

    def test_rejeita_dados_invalidos(self):
        for campos in (("", 0, 1), ("A", 0, 0), ("A", -1, 1), ("A", 0, True), ("A", 0, 1, 1)):
            with self.subTest(campos=campos), self.assertRaises(ValueError):
                Pedido(*campos)

    def test_mesmo_trabalho_sem_interrupcao_nas_duas_politicas(self):
        for politica in ("chegada", "prioridade"):
            r = simular(list(CENARIO), politica)
            self.assertEqual(sum(x.fim - x.inicio for x in r), 15)
            self.assertEqual(r[-1].fim, 15)
            self.assertTrue(all(a.fim <= b.inicio for a, b in zip(r, r[1:])))
            self.assertCountEqual([x.pedido for x in r], CENARIO)


if __name__ == "__main__":
    unittest.main()
