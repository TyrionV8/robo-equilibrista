"""Testes unitários do protocolo serial, cálculos elétricos e simulador."""

from __future__ import annotations

import unittest

from backend.protocolo import (
    analisar_linha_serial,
    calcular_estado_eletrico,
    gerar_trecho_cpp,
    mapear_pwm_arduino,
    valores_padrao,
)
from backend.simulador import SimuladorRobo


class TestProtocolo(unittest.TestCase):
    def test_parse_telemetria(self) -> None:
        linha = (
            "angulo:-1.25,angulo_equilibrio:0.00,termo_P:-25.0,"
            "termo_I:1.5,termo_D:3.2,termo_V:-0.10,comando_pid:-20,comando_motor:-18"
        )
        res = analisar_linha_serial(linha)
        self.assertEqual(res["tipo"], "telemetria")
        self.assertAlmostEqual(res["dados"]["angulo"], -1.25)
        self.assertAlmostEqual(res["dados"]["comando_motor"], -18.0)

    def test_parse_ajustes_e_confirmacao(self) -> None:
        linha = (
            "# kp=20.00  ki=0.00  kd=0.800  angulo_equilibrio=0.00  angulo_queda=35.0  "
            "pwm_minimo=40  divisor_amostragem=4  filtro_passa_baixas=3  telemetria=ligada"
        )
        res = analisar_linha_serial(linha)
        self.assertEqual(res["tipo"], "ajustes")
        self.assertTrue(res["completa"])
        self.assertTrue(res["telemetria_ligada"])
        self.assertEqual(res["ajustes"]["kp"], 20.0)
        self.assertEqual(res["ajustes"]["pwm_minimo"], 40.0)

        conf = analisar_linha_serial("# ok kp=24.50")
        self.assertEqual(conf["tipo"], "confirmacao")
        self.assertEqual(conf["ajustes"]["kp"], 24.5)

    def test_parse_falhas_e_fases(self) -> None:
        ev_desvio = analisar_linha_serial("# Desvio do giroscopio: 0.517 graus/s")
        self.assertEqual(ev_desvio["tipo"], "mensagem")
        self.assertAlmostEqual(ev_desvio["desvio_giroscopio_dps"], 0.517)

        ev_int = analisar_linha_serial("# Falha: o MPU6050 parou de avisar pelo INT (D2). Motor desligado.")
        self.assertEqual(ev_int["falha_hardware"], "int")
        self.assertEqual(ev_int["fase"], "erro")

        ev_i2c = analisar_linha_serial("# ERRO: o MPU6050 nao respondeu. Confira VCC, GND, SDA (A4) e SCL (A5).")
        self.assertEqual(ev_i2c["falha_hardware"], "i2c")
        self.assertEqual(ev_i2c["fase"], "erro")

    def test_mapeamento_pwm_zona_morta(self) -> None:
        self.assertEqual(mapear_pwm_arduino(0, 40), (0, 0, "parado"))
        self.assertEqual(mapear_pwm_arduino(1, 40), (40, 0, "frente"))
        self.assertEqual(mapear_pwm_arduino(255, 40), (255, 0, "frente"))
        self.assertEqual(mapear_pwm_arduino(-1, 40), (0, 40, "re"))
        self.assertEqual(mapear_pwm_arduino(-255, 40), (0, 255, "re"))

    def test_estado_eletrico_ponte_h(self) -> None:
        params = valores_padrao()
        tel = {
            "angulo": 4.0,
            "angulo_equilibrio": 0.0,
            "termo_P": 80.0,
            "termo_I": 0.0,
            "termo_D": 8.0,
            "termo_V": 0.0,
            "comando_pid": 88.0,
            "comando_motor": 88.0,
        }
        el = calcular_estado_eletrico(tel, params, "equilibrando", None)
        self.assertEqual(el["sentido_motor"], "frente")
        self.assertTrue(el["ponte_h"]["q1"])
        self.assertTrue(el["ponte_h"]["q4"])
        self.assertFalse(el["ponte_h"]["q2"])
        self.assertEqual(el["taxa_int_hz"], 200.0)
        self.assertEqual(el["led_d13"], "aceso")
        self.assertGreater(el["pwm_in1"], 40)
        self.assertEqual(el["pwm_in2"], 0)
        self.assertEqual(el["pwm_in3"], el["pwm_in1"])
        self.assertEqual(el["pwm_in4"], 0)
        self.assertTrue(el["ponte_h_b"]["q5"])
        self.assertTrue(el["ponte_h_b"]["q8"])

        # Caído: corta motor
        el_caido = calcular_estado_eletrico(tel, params, "caido", None)
        self.assertEqual(el_caido["pwm_in1"], 0)
        self.assertEqual(el_caido["pwm_in2"], 0)
        self.assertEqual(el_caido["ponte_h"]["modo"], "roda_livre")
        self.assertEqual(el_caido["led_d13"], "apagado")

    def test_simulador_e_exportacao_cpp(self) -> None:
        sim = SimuladorRobo()
        ok, _ = sim.executar_comando("kp 25")
        self.assertTrue(ok)
        self.assertEqual(sim.parametros["kp"], 25.0)

        tel, el, _ = sim.avancar()
        self.assertIn("angulo", tel)
        self.assertIn("pwm_in1", el)

        sim.simular_falha("int")
        _, el_falha, _ = sim.avancar()
        self.assertEqual(el_falha["falha_hardware"], "int")
        self.assertEqual(el_falha["led_d13"], "erro")

        cpp = gerar_trecho_cpp(sim.parametros)
        self.assertIn("float Kp = 25.00;", cpp)
        self.assertIn("uint8_t divisorDeAmostragem = 4;", cpp)


if __name__ == "__main__":
    unittest.main()
