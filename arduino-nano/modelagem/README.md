# Modelagem e análise em frequência

[`bode_atualizado.py`](bode_atualizado.py) monta o modelo linear do robô com as medidas
reais, calcula as funções de transferência, analisa os ganhos dos testes no diagrama de Bode
e simula a resposta com o mesmo filtro derivativo do firmware. Ele grava os quatro gráficos
desta pasta.

```bash
python3 arduino-nano/modelagem/bode_atualizado.py
```

Requer NumPy, SciPy e Matplotlib. Com `--sem-graficos`, só imprime os resultados.

## O modelo

O robô é tratado como um pêndulo invertido sobre rodas, com equações obtidas por Lagrange e
linearizadas perto da vertical. A entrada é a tensão nos motores e a saída é a inclinação:

- **P(s) = Θ(s) / V(s)**: função de transferência da planta, em rad/V, onde **s** é a
  variável de Laplace, **Θ** a inclinação e **V** a tensão no motor.
- **C(s) = Kp + Ki/s + Kd·Nf·s/(s + Nf)**: o PID com filtro no termo derivativo, de
  frequência de corte **Nf** = 2π·f, em rad/s.
- **L(s) = C(s)·P(s)·e^(−sτ)**: a malha aberta, com um atraso **τ** de 10 ms que soma o ciclo
  de 5 ms e o filtro interno de 4,8 ms do sensor. Esse atraso é uma estimativa.

Os ganhos do firmware estão em PWM por grau. A conversão para volts por radiano usa a tensão
máxima no motor (**V_MAX**, estimada em 6,8 V): K[V/rad] = k[PWM/°] · (V_MAX / 255) · (180 / π).

| Grandeza | Primeiro par de baterias | Robô final |
|---|---:|---:|
| Massa total | 0,378 kg | 0,398 kg |
| Massa do corpo (sem as rodas) | 0,328 kg | 0,348 kg |
| Altura do centro de massa acima do eixo | 9,41 cm | 9,81 cm |
| Inércia em torno do eixo das rodas | 4,39 × 10⁻³ kg·m² | 4,94 × 10⁻³ kg·m² |

O modelo final ("Modelo 2b" no script) inclui a inércia do rotor e das engrenagens refletida
na roda (4 × 10⁻⁴ kg·m²) e eficiência de 0,55 nos motorredutores TT 1:90. Ele tem um polo
instável em +6,66 s⁻¹: sem controle, uma inclinação pequena é multiplicada por 2,7 a cada 0,15 s.

## O que o modelo diz sobre os testes

Com V_MAX de 6,8 V e atraso de 10 ms:

| Configuração | ωc (rad/s) | Margem de fase |
|---|---:|---:|
| Teste 8: 25 / 68 / 1,55, filtro D de 25 Hz | 72,5 | 51,3° |
| Ganhos do teste 9 com o filtro antigo de 25 Hz | 87,8 | 34,1° |
| Teste 9: 32 / 70 / 1,80, filtro D de 70 Hz | 93,9 | 46,1° |
| Teste 10: 34 / 75 / 1,85, filtro D de 70 Hz | 97,6 | 42,7° |

**ωc** é a frequência em que o ganho da malha cai para 1 (0 dB). Todas as configurações são
estáveis no modelo linear.

O modelo explica uma parte do resultado: subir o filtro D de 25 Hz para 70 Hz devolve 12° de
margem aos ganhos mais altos do teste 9, por isso Kd 1,80 chicoteou no teste 4 (filtro de
25 Hz) e funcionou no teste 9. Mas a margem do teste 9 ainda é **menor** que a do teste 8, e
na prática o teste 9 foi muito melhor. A diferença vem do que o modelo linear não tem: a zona
morta e a folga das engrenagens. Com PWM mínimo 34, as correções pequenas passam a mover as
rodas. Os ganhos foram ajustados experimentalmente; o modelo serve para entender o resultado,
não para deduzi-lo.

## Gráficos

| Arquivo | Conteúdo |
|---|---|
| [`bode_atualizado_planta.png`](bode_atualizado_planta.png) | Bode da planta P(s) para os três conjuntos de massa |
| [`bode_atualizado_malha.png`](bode_atualizado_malha.png) | Bode de L(s), comparando o filtro D de 25 Hz e de 70 Hz |
| [`bode_atualizado_resposta.png`](bode_atualizado_resposta.png) | Resposta simulada a partir de 5° de inclinação |
| [`bode_atualizado_polos.png`](bode_atualizado_polos.png) | Polos em malha aberta e em malha fechada |

<img src="bode_atualizado_malha.png" alt="Diagrama de Bode da malha aberta comparando o filtro derivativo de 25 Hz e de 70 Hz" width="100%">
