# Versão 1: Arduino Nano

Firmware, circuito, estrutura impressa, modelagem e registros de sintonia da primeira versão
do robô, feita em dupla por Davi Monteiro Alves e Letícia Lima dos Santos. O **código**
(firmware em C++ e ferramentas em Python) e o **circuito elétrico** são de Davi. A **estrutura
para impressão 3D** foi usada pronta, disponibilizada pelo professor Roberto (projeto original
de Mczapla, licença CC BY-SA 4.0).

| Pasta | Conteúdo |
|---|---|
| [`firmware/`](firmware/robo_equilibrista/robo_equilibrista.ino) | Sketch único, sem bibliotecas externas (1159 linhas, comentado em português) |
| [`hardware/`](hardware/) | Diagramas de ligação para 1 e 2 motores, nos temas claro e escuro |
| [`estrutura-3d/`](estrutura-3d/) | Arquivos STL das bandejas e da presilha do sensor |
| [`modelagem/`](modelagem/) | Modelo eletromecânico, diagramas de Bode e conversão de ganhos |
| [`sintonia/`](sintonia/) | Telemetria dos testes 1 a 11, métricas e o gravador de testes com webcam |

Siglas: **PID** (controlador proporcional-integral-derivativo), **IMU** (unidade de medição
inercial), **I²C** (barramento serial de dois fios), **PWM** (modulação por largura de pulso,
de 0 a 255), **STL** (formato de malha para impressão 3D).

---

## Peças

| Peça | Especificação | Função |
|---|---|---|
| Arduino Nano | ATmega328P, 16 MHz, 5 V | Executa a malha de controle e envia a telemetria |
| MPU6050 (módulo GY-521) | Acelerômetro e giroscópio de 6 eixos | Mede a inclinação; avisa cada medição pelo pino INT |
| MX1508 | Ponte H dupla, 2 a 10 V, 1,5 A por canal | Aciona os dois motores por PWM |
| 2 motorredutores TT azuis | Redução 1:90, engrenagens metálicas, 3 a 6 V, 110 rpm a 6 V | Um por roda (rodas de 65 mm) |
| 2 células Li-ion 18650 | Em série: 7,4 V nominais, 8,4 V carregadas | Alimentação, montadas no topo |
| Chave liga/desliga | Mini chave alavanca | Corta a alimentação |
| Capacitores | 100 µF eletrolítico e 100 nF cerâmicos | Filtram picos da ponte H e o ruído das escovas dos motores |

A eletrônica (Nano, MPU6050 e MX1508) fica em uma única placa perfurada, na bandeja de
baixo. As baterias ficam no topo.

### Medidas do robô montado (08/12/2026)

| Grandeza | Valor |
|---|---|
| Massa total | 0,398 kg (0,378 kg com o primeiro par de baterias) |
| Raio da roda | 3,25 cm |
| Altura da estrutura impressa | 13,0 cm, da base da bandeja inferior ao topo da superior |
| Topo das baterias | 21,0 cm do chão |
| Centro de massa do corpo | 9,8 cm acima do eixo das rodas |

---

## Ligações

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="hardware/pinagem-dois-motores-escuro.png">
  <img alt="Diagrama de ligações com dois motores: MPU6050 em A4, A5 e D2; MX1508 em D9, D10, D3 e D11" src="hardware/pinagem-dois-motores.png" width="100%">
</picture>

| Pino do Nano | Ligação | Função |
|---|---|---|
| A4 / A5 | MPU6050 SDA / SCL | I²C a 400 kHz |
| D2 | MPU6050 INT | Interrupção externa: uma medição pronta a cada 5 ms (200 Hz) |
| 5V / GND | MPU6050 VCC / GND | Alimentação do sensor (o GY-521 tem regulador próprio) |
| D9 / D10 | MX1508 IN1 / IN2 | Motor A (frente / ré), PWM do Timer 1 |
| D3 / D11 | MX1508 IN3 / IN4 | Motor B (frente / ré), PWM do Timer 2 |
| D13 | LED da placa | Aceso: equilibrando. Piscando: calibrando ou falha |
| VIN / GND | Bateria + / − | 7,4 a 8,4 V depois da chave. O GND precisa ser comum a tudo |

Com um único motor de eixo duplo, use só D9 e D10 ([diagrama](hardware/pinagem.png)).

Cuidados elétricos:

- O MX1508 suporta no máximo 10 V: use duas células (2S). Três células queimam o driver.
- Solde o capacitor de 100 µF direto nos terminais de alimentação do MX1508, e um de 100 nF
  em cada motor. Sem eles, o Nano reinicia nas partidas e o I²C trava com o ruído das escovas.
- Monte o sensor deitado, com a seta **Y** apontando para a frente do robô.

---

## Gravar o firmware

Com o [Arduino CLI](https://arduino.github.io/arduino-cli/), a partir da raiz do repositório:

```bash
arduino-cli core install arduino:avr
```

```bash
arduino-cli compile --fqbn arduino:avr:nano:cpu=atmega328 arduino-nano/firmware/robo_equilibrista
```

```bash
arduino-cli upload -p /dev/ttyUSB0 --fqbn arduino:avr:nano:cpu=atmega328 arduino-nano/firmware/robo_equilibrista
```

`--fqbn` escolhe a placa. Clones com o bootloader antigo usam `cpu=atmega328old`. O sketch
ocupa 55% da memória de programa e 43% da RAM.

---

## Primeiro uso

1. Abra a serial a 115200 baud (fim de linha "Nova linha") ou use o [`terminal-pid`](../terminal-pid/).
2. Deixe o robô parado por 2 s ao ligar: o LED pisca enquanto o desvio do giroscópio é medido.
3. Confira os sentidos:
   - inclinado para a frente, `angulo` deve ficar positivo; se não, `INVERTER_SENTIDO_DO_ANGULO = true`;
   - inclinado para a frente, as rodas devem girar para a frente; se não, inverta
     `INVERTER_SENTIDO_DO_MOTOR` (motor A) ou `INVERTER_SENTIDO_DO_MOTOR_B`.
4. Segure o robô em equilíbrio e envie `marcar_equilibrio`.
5. Encontre a zona morta: `kp 5`, `ki 0`, `kd 0` e suba `pwm_minimo` até o motor girar sem engasgar.
6. Sintonize: suba `kp` até oscilar, suba `kd` até amortecer, e use `ki` para tirar o desvio.
   A [sintonia de 08/12](sintonia/) mostra esse processo com dados.

Em um robô parecido com este, teste antes a configuração com que o firmware já liga: os passos
5 e 6 podem não ser necessários.

### Configuração que funcionou

Validada nos testes 9 e 11 (robô de 0,398 kg, baterias entre 7,4 e 8,0 V). O firmware liga com
estes valores, sem precisar do cabo USB:

```cpp
float Kp = 32.0;                          // PWM por grau
float Ki = 70.0;                          // PWM por grau·segundo
float Kd = 1.80;                          // PWM por grau/segundo
float anguloDeEquilibrio = -0.18;         // graus
int   pwmMinimo = 34;                     // PWM
bool  usarFiltroNoTermoD = true;
float frequenciaDoFiltroDoTermoD = 70.0;  // Hz
bool  usarLacoDeVelocidade = true;
float Kv = 0.012;                         // graus de alvo por unidade de comando
```

O ângulo de equilíbrio depende de onde as baterias estão: 1 mm de deslocamento para a frente
muda o equilíbrio em cerca de 0,23°.

O `pid-robot` reenvia ao conectar os últimos valores usados nele, guardados em
`~/.config/pid-robot/ultimo-envio.json`. Para partir dos valores do firmware, apague esse arquivo
antes de abrir o programa.

---

## Comandos pela serial

| Comando | O que faz |
|---|---|
| `kp <v>` · `ki <v>` · `kd <v>` | Ganhos proporcional, integral e derivativo |
| `angulo_equilibrio <v>` · `marcar_equilibrio` | Ângulo de equilíbrio em graus; `marcar_equilibrio` usa o ângulo atual |
| `pwm_minimo <v>` | Menor PWM aplicado, para vencer o atrito das engrenagens |
| `angulo_queda <v>` | Inclinação (5 a 80°) a partir da qual os motores desligam |
| `peso_giroscopio <v>` | Peso γ do giroscópio no filtro complementar (padrão 0,98, cerca de 0,25 s) |
| `divisor_amostragem <v>` | Frequência de medição: 1000 / (1 + divisor) Hz (padrão 4, 200 Hz) |
| `filtro_passa_baixas <v>` | Filtro interno do MPU6050: 1 (188 Hz) a 6 (5 Hz), padrão 3 (42 Hz) |
| `usar_filtro_d 1` · `filtro_termo_d <Hz>` | Passa-baixas só no termo D |
| `usar_laco_velocidade 1` · `kv <v>` | Inclina o alvo para trás quando o robô anda, para frear sem encoder |
| `usar_curva 1` · `curva_motor <v>` | Curva cúbica no comando: suave perto de zero, força total nos extremos |
| `usar_rampa 1` · `rampa_motor <v>` | Limita a variação do PWM por segundo |
| `telemetria` · `valores` · `ajuda` | Liga a telemetria (compatível com o Plotter Serial), lista os ajustes, mostra a ajuda |

A telemetria sai a 10 Hz, uma linha por amostra:

```text
angulo:-1.23,angulo_equilibrio:0.00,termo_P:-24.6,termo_I:0.0,termo_D:3.1,termo_V:0.00,comando_pid:-21,comando_motor:-21
```

---

## Problemas comuns

| Sintoma | Causa provável | Solução |
|---|---|---|
| LED pisca rápido ao ligar | MPU6050 não responde no I²C | Confira VCC, GND, SDA (A4) e SCL (A5) |
| "O MPU6050 parou de avisar pelo INT" | Pulso de interrupção perdido | Confira o fio entre INT e D2 |
| As rodas giram contra a queda | Sentido do motor ou do ângulo invertido | Ajuste as constantes `INVERTER_*` ou troque os fios do motor |
| O ângulo escorrega parado | Robô se mexeu na calibração | Mantenha-o imóvel nos 2 s após ligar |
| O Nano reinicia quando o motor parte | Queda de tensão | Carregue as baterias e solde o capacitor de 100 µF |
| O robô anda sempre para o mesmo lado | Equilíbrio fora do zero | Reajuste `angulo_equilibrio` com o robô parado em pé |
