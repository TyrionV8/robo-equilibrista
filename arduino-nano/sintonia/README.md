# Sintonia do PID: testes 1 a 11 (08/12/2026)

Onze testes gravados em uma manhã, cada um com vídeo da webcam e telemetria do robô
sincronizados. O resultado foi a configuração usada desde então: o robô fica em pé, parado
no mesmo lugar, com desvio padrão de 0,5° na inclinação.

Notação: **PID** (controlador proporcional-integral-derivativo); **Kp**, **Ki**, **Kd** são os
ganhos do firmware, em PWM por grau, por grau·segundo e por grau/segundo; **PWM** é o comando
do motor, de 0 a 255; **Kv** é o ganho do laço de velocidade (graus por unidade de comando);
**θ** é a inclinação do robô, em graus.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../docs/evolucao-testes-escuro.svg">
  <img alt="Desvio padrão da inclinação em cada teste: os testes 9 e 11, com a configuração final, ficam em 0,51° e 0,53°; os demais entre 1,36° e 4,80°" src="../../docs/evolucao-testes-claro.svg" width="100%">
</picture>

## Os testes

Robô de 0,398 kg a partir do teste 2 (troca por baterias 20 g mais pesadas). Todos com filtro
complementar γ = 0,98 e medição a 200 Hz. **Desvio** é o desvio padrão de θ nos primeiros
23 s, contando só o tempo em pé. **Em pé** é a fração desse tempo sem queda.

| Teste | Kp / Ki / Kd | Kv | PWM mínimo | Filtro D | Equilíbrio | Desvio | Em pé | O que mostrou |
|---:|---|---:|---:|---:|---:|---:|---:|---|
| 1 | 22,5 / 80 / 1,25 | 0,008 | 24 | 25 Hz | +0,08° | 1,36° | 100% | Balanço lento de 0,5 Hz: o termo integral acumulava até −58 PWM |
| 2 | 22,5 / 45 / 1,35 | 0,008 | 24 | 25 Hz | +0,08° | 3,70° | 73% | Com 20 g a mais no topo, Ki 45 ficou perto do mínimo e o robô passeou |
| 3 | 25 / 65 / 1,50 | 0,008 | 24 | 25 Hz | +0,08° | 2,51° | 90% | Recuperou a estabilidade (0,89° no trecho calmo) |
| 4 | 27 / 70 / 1,80 | 0,005 | 26 | 25 Hz | +0,08° | 4,77° | 84% | Cinco mudanças de uma vez: Kd alto com filtro de 25 Hz chicoteou e o robô girou 90° |
| 5 | 25 / 80 / 1,50 | 0,008 | 24 | 25 Hz | +0,08° | 3,86° | 89% | Ki 80 satura o termo integral e lança o robô de um lado ao outro |
| 6 | 27 / 65 / 1,60 | 0,008 | 24 | 25 Hz | +0,08° | 4,57° | 77% | 5 de 6 quedas para a frente: baterias cerca de 1 mm à frente do centro |
| 7 | 25 / 65 / 1,50 | 0,008 | 24 | 25 Hz | −0,15° | 1,66° | 98% | Corrigir o ângulo de equilíbrio zerou o viés |
| 8 | 25 / 68 / 1,55 | 0,008 | 24 | 25 Hz | −0,18° | 2,71° | 90% | Limite do ajuste suave: as correções pequenas ficavam presas na zona morta |
| **9** | **32 / 70 / 1,80** | **0,012** | **34** | **70 Hz** | **−0,18°** | **0,51°** | **100%** | **Mudança de patamar: em pé o tempo todo e parado no mesmo ponto** |
| 10 | 34 / 75 / 1,85 | 0,012 | 36 | 70 Hz | −0,16° | 4,80° | 100% | Passou do ponto: firme nos primeiros 10 s, nervoso depois |
| **11** | **32 / 70 / 1,80** | **0,012** | **34** | **70 Hz** | **−0,18°** | **0,53°** | **100%** | **41,8 s seguidos, com empurrão e puxão do cabo; caiu ao sair da mesa** |

Os testes 1 e 2 foram gravados por 9 e 12 s. Os números saem de
[`telemetria/`](telemetria/) e são recalculados por [`docs/gerar_figuras.py`](../../docs/gerar_figuras.py).
O arquivo [`metricas.json`](metricas.json) traz estatísticas por trecho de cada teste
(termos P, I, D e V, comando do motor e transições entre em pé e caído).

## Teste 11 em detalhe

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../docs/teste11-escuro.svg">
  <img alt="Inclinação no teste 11: 41,8 s seguidos em pé, dentro de ±1° quase todo o tempo; empurrão com o dedo aos 11,6 s (−1,81°, de volta em 0,46 s); desvio padrão de 0,57° entre 15 e 34 s; puxão do cabo USB aos 35,7 s (+11,95°, abaixo de 1° de novo em 1,7 s); queda aos 41,96 s quando a roda saiu da mesa" src="../../docs/teste11-claro.svg" width="100%">
</picture>

- **Empurrão com o dedo (11,6 s):** inclinou até −1,81° e voltou a −0,15° em 0,46 s.
- **Entre 15 e 34 s:** média de −0,20° para um alvo de −0,18°, desvio de 0,57°.
- **Cabo USB (35,7 s):** sem encoder, o robô derivou até o canto e o cabo puxou: +11,95°. Ele
  voltou a menos de 1° em 1,7 s.
- **Queda (41,96 s):** recuou para a borda de trás da mesa e a roda saiu dela.

## O que a sintonia ensinou

1. **Mudar uma coisa por vez.** O teste 4 alterou cinco parâmetros e ficou impossível saber
   qual causou o chicote.
2. **O ângulo de equilíbrio é físico.** Baterias 1 mm à frente do centro deslocam o equilíbrio
   em 0,23°. O termo integral compensava esse viés, mas com atraso; corrigir o alvo (teste 7)
   resolveu na origem.
3. **A zona morta dos motorredutores define o patamar.** Com PWM mínimo 24 e filtro D de
   25 Hz, as correções pequenas não moviam as rodas. Subir o PWM mínimo para 34, o filtro
   para 70 Hz e os ganhos juntos (teste 9) mudou o comportamento de uma vez.
4. **Massa no topo muda a sintonia.** Trocar as baterias acrescentou 20 g a 16,5 cm do eixo:
   o torque da gravidade subiu 10,7% e a inércia, 12,5%. O Ki que funcionava deixou de funcionar.
5. **Gravações de 10 s são curtas demais.** A partir do teste 3, cada teste durou 23 s.

## Como os testes foram gravados

[`registrar_teste.py`](registrar_teste.py) grava a webcam (640 × 480, cerca de 30 quadros
por segundo, via `v4l2-ctl`) e, ao mesmo tempo, a telemetria lida pelo
[monitor web](../../monitor-web/). Ele também pode aplicar parâmetros ao começar e zerar os
ganhos ao terminar. O monitor precisa estar rodando na porta 8766:

```bash
python3 monitor-web/robo_visual.py --porta /dev/ttyUSB0 --web-port 8766 --sem-navegador
```

```bash
python3 arduino-nano/sintonia/registrar_teste.py --saida registros/12_teste12 --duracao 23 --titulo "Teste 12" --set kp=32 --set ki=70 --set kd=1.8 --zerar-no-fim
```

O segundo comando grava `registros/12_teste12.mp4` e `registros/12_teste12.json`. Os vídeos
originais dos testes 1 a 11 não estão no repositório; a telemetria de cada um está em
[`telemetria/`](telemetria/).
