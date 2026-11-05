# Robô equilibrista — Arduino Nano

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/ilustracao-robo-escuro.png">
  <img alt="Ilustração simplificada da estrutura e componentes do robô equilibrista" src="docs/ilustracao-robo.png" width="720">
</picture>

</div>

Robô de duas rodas com pêndulo invertido que se equilibra sozinho. As duas rodas são movidas por um **único micromotor de corrente contínua (DC, *Direct Current*) com eixo passante**, permitindo apenas movimento longitudinal (frente e ré).

O firmware está em [`robo_equilibrista/robo_equilibrista.ino`](robo_equilibrista/robo_equilibrista.ino). Não utiliza bibliotecas externas: a comunicação com a unidade de medição inercial (IMU, *Inertial Measurement Unit*) MPU6050 é feita diretamente nos registradores via barramento I2C (*Inter-Integrated Circuit*, através de `<Wire.h>`) a 400 kHz, sincronizada a 200 Hz por interrupção de hardware.

---

## Peças

| Peça | Especificação | Função |
|---|---|---|
| **Arduino Nano** | ATmega328P (16 MHz, 5 V) | Controlador da malha e telemetria |
| **MPU6050 (GY-521)** | Acelerômetro + giroscópio de 6 eixos | Medição inercial e pulso de interrupção em D2 |
| **MX1508** | Ponte H dupla (2 a 10 V, 1,5 A por canal) | Driver do motor por modulação por largura de pulso (PWM, *Pulse-Width Modulation*) |
| **Motor DC TT com redução** | 3 a 6 V, redução 1:48, 200 RPM (*Rotations Per Minute*), eixo duplo | Movimenta ambas as rodas em conjunto |
| **2 baterias Li-ion 18650** | Em série (7,4 V nominais / 8,4 V pico) + suporte | Alimentação de potência e lógica |
| **Chave liga/desliga** | Mini chave alavanca | Seccionamento da alimentação |
| **Capacitores** | 100 µF eletrolítico + 100 nF cerâmico | Filtram surtos da ponte H e ruídos de escova do motor |

---

## Estrutura Mecânica e Arquivos 3D (CAD)

O chassi é modular, desenhado em software de desenho assistido por computador (CAD, *Computer-Aided Design*) e interligado por 4 hastes cilíndricas de $1/4''$ (~6 mm). Os arquivos STL (*Stereolithography*) para impressão 3D estão em [`estrutura_CAD/files/`](estrutura_CAD/files/):

| Arquivo STL | Nível | Função |
|---|:---:|---|
| [`Base_v40.stl`](estrutura_CAD/files/Base_v40.stl) | Inferior | Berço do motor TT e furação para as 4 colunas verticais |
| [`Clip_v40.stl`](estrutura_CAD/files/Clip_v40.stl) | Inferior | Presilha de travamento por pressão (*snap-fit*) para a IMU logo abaixo do eixo |
| [`MidLevel_v40.stl`](estrutura_CAD/files/MidLevel_v40.stl) | Médio | Plataforma para o driver MX1508 e chave geral |
| [`UpperNano_v40.stl`](estrutura_CAD/files/UpperNano_v40.stl) | Superior | Berço inferior para o Nano e suporte superior para 2 baterias 18650 |
| [`UpperESP32C3_v40.stl`](estrutura_CAD/files/UpperESP32C3_v40.stl) | Superior | Variante alternativa para microcontrolador ESP32-C3 Super Mini |

> As baterias no topo elevam intencionalmente o centro de massa, aumentando a inércia rotacional do pêndulo invertido. Isso torna o tombamento mais lento, facilitando a ação corretiva da malha proporcional-integral-derivativa (PID). Projeto original por Mczapla no Thingiverse ([thing:7091364](https://www.thingiverse.com/thing:7091364), CC BY-SA 4.0).

---

## Pinagem e Conexões

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pinagem-escuro.png">
  <img alt="Diagrama de ligações do robô equilibrista" src="docs/pinagem.png" width="85%">
</picture>

</div>

```text
  BATERIA 2S (7,4 V)
    (+) ──[ CHAVE ]──┬─────────────────────────────► MX1508  (+)
                     └─────────────────────────────► Nano    VIN
    (−) ─────────────┬─────────────────────────────► MX1508  (−)
                     └─────────────────────────────► Nano    GND  [TERRA COMUM]

  ARDUINO NANO                  MX1508                     MOTOR TT
  ┌───────────┐                ┌───────────────┐          ┌─────────┐
  │        D9 ├───────────────►│ IN1   MOTOR-A ├──────────┤    M    │
  │       D10 ├───────────────►│ IN2   MOTOR-A ├──────────┤ 2 rodas │
  │           │                │ IN3  (livre)  │          └─────────┘
  │           │                │ IN4  (livre)  │
  │           │                └───────────────┘
  │           │
  │           │                 MPU6050 (GY-521)
  │           │                ┌───────────────┐
  │        5V ├────────────────┤ VCC           │
  │       GND ├────────────────┤ GND           │
  │        A5 ├────────────────┤ SCL           │
  │        A4 ├────────────────┤ SDA           │
  │        D2 │◄───────────────┤ INT           │ (interrupção a 200 Hz)
  └───────────┘                └───────────────┘
```

| Pino Nano | Conexão | Função |
|---|---|---|
| **A4** / **A5** | MPU6050 **SDA** / **SCL** | Barramento I2C a 400 kHz |
| **D2** | MPU6050 **INT** | Interrupção externa (`INT0`): avisa cada nova medição pronta a 200 Hz |
| **5V** / **GND** | MPU6050 **VCC** / **GND** | Alimentação lógica do sensor (módulo GY-521 tem regulador interno) |
| **D9** / **D10** | MX1508 **IN1** / **IN2** | Saídas PWM do Timer 1 (D9 = frente, D10 = ré) |
| **VIN** / **GND** | Bateria **(+)** / **(−)** | 7,4 a 8,4 V da bateria (após a chave geral). **GND comum é obrigatório** |

### Cuidados Elétricos
- **Tensão máxima no MX1508**: 10 V (use apenas 2 células de lítio 2S; baterias 3S queimam o driver).
- **Capacitores contra ruído**: solde o capacitor de 100 µF direto nos pinos `+` e `−` do MX1508 para evitar quedas bruscas de tensão. Solde 100 nF direto nos terminais do motor para atenuar interferência eletromagnética (EMI) que trava o I2C.
- **Montagem da IMU**: sensor deitado na presilha inferior, com a seta **Y** apontando para a **frente** do robô.

---

## Primeiro Uso e Calibração

1. **Grave o sketch** [`robo_equilibrista.ino`](robo_equilibrista/robo_equilibrista.ino) e abra o Monitor Serial a **115200 baud** ("Nova Linha").
2. **Deixe o robô parado por 2 s** ao ligar: o LED pisca enquanto calibra o desvio estático do giroscópio.
3. **Verifique os sentidos**:
   - Incline para a frente no ar: `angulo` na telemetria deve ser positivo. Se for negativo, altere `INVERTER_SENTIDO_DO_ANGULO = true`.
   - Incline para a frente: as rodas devem girar para a frente (na direção da queda). Se girarem para trás, mude `INVERTER_SENTIDO_DO_MOTOR = true`.
4. **Ponto de equilíbrio**: segure o robô equilibrado com as mãos e envie `marcar_equilibrio`.
5. **Zona morta do motor**: mande `kp 5`, `kd 0` e vá subindo `pwm_minimo` até o menor valor em que o motor realmente gira sem engasgar (típico: 35 a 45).
6. **Sintonia do PID**:
   - Suba **$K_p$** (`kp 20`) até o robô reagir e oscilar de forma contínua.
   - Suba **$K_d$** (`kd 0.8`) até amortecer a oscilação sem vibrar as engrenagens.
   - Se o robô andar para um lado, ajuste `angulo_equilibrio` e use um **$K_i$** pequeno (`ki 10`).

---

## Ajuste do PID e Comandos Seriais

Os parâmetros podem ser alterados ao vivo pelo Monitor Serial (115200 baud) ou pela interface de terminal:

| Comando | Descrição |
|---|---|
| `kp <v>` / `ki <v>` / `kd <v>` | Ganhos proporcional, integral e derivativo |
| `angulo_equilibrio <v>` | Ponto de equilíbrio em graus (`marcar_equilibrio` usa o ângulo atual) |
| `pwm_minimo <v>` | Patamar mínimo de PWM para vencer o atrito da redução (zona morta) |
| `angulo_queda <v>` | Inclinação limite (5 a 80°) para desligar os motores por segurança |
| `peso_giroscopio <v>` | Ponderação do filtro complementar (padrão 0.98: $\tau \approx 0{,}25\text{ s}$) |
| `divisor_amostragem <v>` | Taxa de conversão: $1000 / (1 + \text{divisor})$ Hz (padrão 4 = 200 Hz) |
| `filtro_passa_baixas <v>` | Filtro digital de hardware da IMU (1 = 188 Hz a 6 = 5 Hz; padrão 3 = 42 Hz) |
| `usar_filtro_d 1` / `filtro_termo_d 25` | Filtro passa-baixas exclusivo no termo D em Hz |
| `usar_laco_velocidade 1` / `kv 0.02` | Inclina o alvo para trás ao andar para frear o robô sem encoder |
| `usar_curva 1` / `curva_motor 0.5` | Curva cúbica para suavidade no zero e força máxima nos extremos |
| `usar_rampa 1` / `rampa_motor 1500` | Limita a variação máxima de PWM por segundo (*slew-rate*) |
| `telemetria` / `valores` / `ajuda` | Liga telemetria (compatível com Plotter Serial) / lista ajustes / exibe ajuda |

---

## Interface de Terminal (`pid-robot`)

Para calibrar visualmente sem digitar comandos à mão, utilize a interface em modo texto (TUI, *Terminal User Interface*) inclusa em [`ferramentas/pid-robot`](ferramentas/pid-robot) (Python 3 puro, sem necessidade de `pip`):

```bash
python3 ferramentas/pid-robot
```

| Teclas | Função |
|:---:|---|
| `↑` `↓` | Escolhe o parâmetro |
| `←` `→` / `+` `-` | Ajusta o valor (passo normal / ajuste fino em $1/10$) |
| `Espaço` | Liga/desliga a técnica selecionada (filtro no D, laço de velocidade, curva ou rampa) |
| `0` a `9` e `Enter` | Digita o valor diretamente |
| `m` / `t` | Marca ângulo atual como equilíbrio / liga e desliga telemetria |
| `c` | Libera a porta serial para gravação pela Arduino IDE |
| `q` | Encerra e imprime o bloco C++ com os valores prontos para colar no sketch |

Os valores confirmados são salvos em `~/.config/pid-robot/ultimo-envio.json` e reaplicados automaticamente ao reconectar.

---

## Problemas Comuns

| Sintoma | Causa | Solução |
|---|---|---|
| LED piscando rápido ao ligar | MPU6050 não responde no I2C | Verifique conexões VCC (5 V), GND, SDA (A4) e SCL (A5) |
| "O MPU6050 parou de avisar pelo INT" | Falha no pulso de interrupção | Verifique a continuidade do fio entre INT da IMU e D2 do Nano |
| Rodas giram contra a queda e o robô tomba | Sentido do motor ou ângulo invertido | Inverta `INVERTER_SENTIDO_DO_MOTOR` ou os fios do borne do motor |
| Ângulo escorrega com o robô parado | Movimento durante o boot | Mantenha o robô totalmente imóvel nos primeiros 2 s após ligar |
| Arduino reinicia quando o motor parte | Queda de tensão / falta de desacoplamento | Recarregue a bateria 2S e solde o capacitor de 100 µF no MX1508 |
| Barramento I2C trava ao acelerar | Ruído eletromagnético das escovas | Solde capacitor de 100 nF nos terminais do motor e afaste os fios lógicos |
