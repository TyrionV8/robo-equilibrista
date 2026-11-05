# Robô Equilibrista — Arduino Nano

<div align="center">

![Arduino C++](https://img.shields.io/badge/Arduino_C++-ATmega328P-00979D?style=flat-square&logo=arduino&logoColor=white)
![Python 3](https://img.shields.io/badge/Python_3-Terminal_TUI-3776AB?style=flat-square&logo=python&logoColor=white)
![CAD](https://img.shields.io/badge/Hardware-CAD_3D_Print-FF6F00?style=flat-square)
![Dependências](https://img.shields.io/badge/Dependências-Nenhuma_(Zero_Libs)-success?style=flat-square)
![Licença 3D](https://img.shields.io/badge/Estrutura_3D-CC_BY--SA_4.0-blue?style=flat-square)

<br>

<img src="estrutura_CAD/images/assembled.jpg" alt="Robô equilibrista montado em funcionamento" width="460">

<p><em>Robô de duas rodas com pêndulo invertido de eixo único, sincronização estrita por interrupção externa de hardware (200 Hz), filtro complementar em ponto flutuante, malha proporcional-integral-derivativa (PID) e interface interativa de terminal em tempo real.</em></p>

</div>

---

## Sumário

- [Visão Geral do Projeto](#visão-geral-do-projeto)
  - [Por que um único motor?](#por-que-um-único-motor)
  - [Dinâmica do Pêndulo Invertido e Centro de Massa](#dinâmica-do-pêndulo-invertido-e-centro-de-massa)
- [Especificações Técnicas e Peças](#especificações-técnicas-e-peças)
- [Estrutura Mecânica e Arquivos 3D (CAD)](#estrutura-mecânica-e-arquivos-3d-cad)
- [Esquema Elétrico e Conexões (Pinagem)](#esquema-elétrico-e-conexões-pinagem)
  - [Diagrama Visual de Ligação](#diagrama-visual-de-ligação)
  - [Esquema Elétrico em Bloco](#esquema-elétrico-em-bloco)
  - [Tabela de Ligações](#tabela-de-ligações)
  - [Cuidados Elétricos e Imunidade a Ruídos (EMI)](#cuidados-elétricos-e-imunidade-a-ruídos-emi)
- [Arquitetura de Controle e Firmware](#arquitetura-de-controle-e-firmware)
  - [1. Ciclo Sincronizado por Interrupção de Hardware (200 Hz)](#1-ciclo-sincronizado-por-interrupção-de-hardware-200-hz)
  - [2. Fusão Sensorial com Filtro Complementar](#2-fusão-sensorial-com-filtro-complementar)
  - [3. Algoritmo de Controle PID](#3-algoritmo-de-controle-pid)
  - [4. Quatro Técnicas Avançadas de Condicionamento de Atuação](#4-quatro-técnicas-avançadas-de-condicionamento-de-atuação)
  - [5. Compensação da Zona Morta do Motor (Deadband)](#5-compensação-da-zona-morta-do-motor-deadband)
- [Interface de Terminal Interativa (pid-robot)](#interface-de-terminal-interativa-pid-robot)
  - [Como Executar](#como-executar)
  - [Tabela de Teclas e Comandos](#tabela-de-teclas-e-comandos)
  - [Recursos da Interface](#recursos-da-interface)
- [Calibração e Sintonia Prática Passo a Passo](#calibração-e-sintonia-prática-passo-a-passo)
- [Referência Completa de Comandos Seriais](#referência-completa-de-comandos-seriais)
  - [Comandos de Controle e Sintonia](#comandos-de-controle-e-sintonia)
  - [Comandos de Registradores de Hardware do MPU6050](#comandos-de-registradores-de-hardware-do-mpu6050)
  - [Formato da Telemetria](#formato-da-telemetria)
- [Diagnóstico e Resolução de Problemas](#diagnóstico-e-resolução-de-problemas)
- [Estrutura do Repositório](#estrutura-do-repositório)
- [Créditos e Licença](#créditos-e-licença)

---

## Visão Geral do Projeto

Este projeto implementa um robô autoequilibrante sobre duas rodas baseado no clássico modelo físico do **pêndulo invertido**. 

O firmware reside em [`robo_equilibrista/robo_equilibrista.ino`](robo_equilibrista/robo_equilibrista.ino) e foi escrito em C++ nativo para a plataforma Arduino Nano (microcontrolador ATmega328P de 16 MHz). Todo o controle periférico da unidade de medição inercial (IMU, *Inertial Measurement Unit*) MPU6050 é executado diretamente nos registradores via barramento serial síncrono I2C (*Inter-Integrated Circuit*, através de `<Wire.h>`) a 400 kHz, sem depender de nenhuma biblioteca externa ou volumosa camada de abstração.

### Por que um único motor?

A esmagadora maioria dos projetos acadêmicos e amadores utiliza dois motores independentes com acionamento diferencial. Embora permita curvas, essa abordagem introduz discrepâncias dinâmicas entre caixas de redução, assimetrias de atrito estático e deriva de trajetória que poluem a sintonia da malha de equilíbrio.

Neste robô, ambas as rodas são acionadas solidariamente por um **único micromotor de corrente contínua (DC, *Direct Current*) com caixa de redução e eixo passante duplo**. O robô movimenta-se exclusivamente em uma dimensão longitudinal (frente e ré). Isso restringe o problema estritamente ao que importa: **o controle de estabilidade angular em um único grau de liberdade**. O resultado é um sistema mecanicamente simples, robusto, de baixo consumo de corrente e com resposta idêntica em ambos os lados do chassi.

### Dinâmica do Pêndulo Invertido e Centro de Massa

Um erro comum em robôs equilibristas é concentrar o peso na base. Na física do pêndulo invertido, a aceleração angular de tombamento $\ddot{\theta}$ em função da inclinação $\theta$ e do torque corretivo $\tau$ obedece à equação de torque:

$$\ddot{\theta} = \frac{m \cdot g \cdot h_{\text{CM}} \cdot \sin(\theta) - \tau}{I}$$

onde $m$ é a massa total, $g$ a gravidade, $h_{\text{CM}}$ a distância do centro de massa ao eixo de rotação e $I$ o momento de inércia em torno do eixo das rodas ($I \approx m \cdot h_{\text{CM}}^2$). 

Ao posicionar as baterias de lítio 18650 no topo da torre mecânica (nível mais elevado), a distância $h_{\text{CM}}$ e o momento de inércia $I$ aumentam consideravelmente. Esse aumento reduz a taxa de aceleração angular com que o robô tomba, tornando a queda mais lenta e suave. Essa janela temporal expandida permite que uma malha digital proporcional-integral-derivativa (PID, *Proportional-Integral-Derivative*) operando a 200 Hz reaja com precisão e sem oscilações violentas.

---

## Especificações Técnicas e Peças

| Componente | Especificação Técnica | Função no Projeto |
|---|---|---|
| **Arduino Nano V3** | ATmega328P (8 bits, 16 MHz, 32 KB Flash, 2 KB SRAM) | Microcontrolador principal; processa a malha de controle e telemetria |
| **MPU6050 (módulo GY-521)** | IMU MEMS de 6 eixos (acelerômetro $\pm 2\text{ g}$ e giroscópio $\pm 500^\circ/\text{s}$) | Unidade inercial de medição; gera o pulso de interrupção de amostragem |
| **MX1508** | Ponte H dupla com MOSFETs integrados (tensão operacional 2–10 V, corrente nominal 1,5 A por canal) | Driver de acionamento do motor em modulação por largura de pulso (PWM, *Pulse-Width Modulation*) |
| **Micromotor DC TT** | Tensão nominal 3–6 V, redução por engrenagens 1:48, 200 RPM (*Rotations Per Minute*) com eixo duplo | Atuador mecânico de tração simultânea para ambas as rodas |
| **2x Baterias Li-ion 18650** | Ligadas em série (configuração 2S: 7,4 V nominais, 8,4 V carga total) | Alimentação primária dos motores e do regulador linear do Arduino Nano |
| **Chave Alavanca** | Mini interruptor liga/desliga de 2 posições | Seccionamento da linha de alimentação principal |
| **Capacitor Eletrolítico 100 µF** | Tensão de trabalho $\ge 16\text{ V}$, montado junto aos pinos de força do MX1508 | Desacoplamento e absorção de transientes de comutação do motor |
| **Capacitor Cerâmico 100 nF** | Montado diretamente nos terminais metálicos do motor TT | Supressão de ruído eletromagnético de faiscamento de escovas |

---

## Estrutura Mecânica e Arquivos 3D (CAD)

O chassi é totalmente modular, projetado em software de desenho assistido por computador (CAD, *Computer-Aided Design*) e estruturado em andares rígidos sobrepostos, guiados e travados por 4 hastes cilíndricas de $1/4''$ (~5,94 a 6,0 mm de diâmetro externo, em acrílico, fibra ou nylon).

Os arquivos de malha para impressão 3D no formato STL (*Stereolithography*) e o acervo fotográfico da montagem encontram-se na pasta [`estrutura_CAD/`](estrutura_CAD/):

| Arquivo STL | Nível | Descrição Funcional |
|---|:---:|---|
| [`Base_v40.stl`](estrutura_CAD/files/Base_v40.stl) | Inferior | Acomoda sob pressão o motor DC TT de eixo duplo, provê furação de passagem para os 4 tarugos e suporta os pinos guia inferiores |
| [`Clip_v40.stl`](estrutura_CAD/files/Clip_v40.stl) | Inferior | Presilha de travamento por pressão (*snap-fit*) que posiciona a placa MPU6050 centralizada exatamente abaixo da linha do eixo das rodas |
| [`MidLevel_v40.stl`](estrutura_CAD/files/MidLevel_v40.stl) | Médio | Plataforma intermediária que abriga o driver MX1508, furações para a chave alavanca geral e guias para passagem limpa da fiação |
| [`UpperNano_v40.stl`](estrutura_CAD/files/UpperNano_v40.stl) | Superior | Plataforma de topo contendo o berço inferior para encaixe do Arduino Nano e berço superior para fixação de 2 células 18650 |
| [`UpperESP32C3_v40.stl`](estrutura_CAD/files/UpperESP32C3_v40.stl) | Superior | Variante alternativa da plataforma superior projetada especificamente para o microcontrolador ESP32-C3 Super Mini |

<div align="center">

| Montagem do Sensor | Nível Intermediário | Nível Superior (Nano) | Chassi Montado |
|:---:|:---:|:---:|:---:|
| <img src="estrutura_CAD/images/MPU6050.jpg" width="180" alt="Fixação do sensor MPU6050"> | <img src="estrutura_CAD/images/MidLevel.jpg" width="180" alt="Nível intermediário com driver"> | <img src="estrutura_CAD/images/Nano.jpg" width="180" alt="Nível superior com Arduino Nano"> | <img src="estrutura_CAD/images/lower.jpg" width="180" alt="Base inferior com motor"> |

</div>

> [!NOTE]
> O projeto original da estrutura mecânica é de autoria de Mczapla no Thingiverse ([thing:7091364](https://www.thingiverse.com/thing:7091364)), licenciado sob Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0). Para detalhes das fontes e medidas de corte das hastes de acrílico, consulte [`estrutura_CAD/README.txt`](estrutura_CAD/README.txt).

---

## Esquema Elétrico e Conexões (Pinagem)

### Diagrama Visual de Ligação

O esquema elétrico do robô está documentado na pasta [`docs/`](docs/). Abaixo, o desenho com alternância automática para fundos claro e escuro:

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pinagem-escuro.png">
  <img alt="Diagrama elétrico do Robô Equilibrista com um motor" src="docs/pinagem.png" width="90%">
</picture>

</div>

<details>
<summary><b>Visualizar diagrama da variante com dois motores independentes</b></summary>
<br>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pinagem-dois-motores-escuro.png">
  <img alt="Diagrama elétrico com dois motores independentes" src="docs/pinagem-dois-motores.png" width="90%">
</picture>

</div>

As páginas interativas de documentação também podem ser visualizadas offline no navegador em [`docs/pinagem.html`](docs/pinagem.html) e [`docs/pinagem-dois-motores.html`](docs/pinagem-dois-motores.html).

</details>

### Esquema Elétrico em Bloco

```text
 BATERIA 2S (7,4 V nominais / 8,4 V pico)
   (+) ──[ CHAVE GERAL ]──┬─────────────────────────────────► MX1508  (+)
                          └─────────────────────────────────► Nano    VIN (7–12 V)
   (−) ───────────────────┬─────────────────────────────────► MX1508  (−)
                          └─────────────────────────────────► Nano    GND  [TERRA COMUM]

  ARDUINO NANO (ATmega328P)           DRIVER MX1508                   MOTOR DC TT
 ┌─────────────────────────┐        ┌──────────────────┐             ┌───────────┐
 │         D9 (Timer 1 PWM)├───────►│ IN1      MOTOR-A ├─────────────┤           │
 │        D10 (Timer 1 PWM)├───────►│ IN2      MOTOR-A ├─────────────┤ M (2 rodas│
 │                         │        │ IN3      (livre) │             │  no eixo) │
 │                         │        │ IN4      (livre) │             └───────────┘
 │                         │        └──────────────────┘
 │                         │
 │                         │         SENSOR IMU MPU6050
 │                         │        ┌──────────────────┐
 │         5V (Regulador)  ├───────►│ VCC (GY-521 LDO) │
 │         GND             ├───────►│ GND              │
 │         A4 (I2C SDA)    ├───────►│ SDA              │
 │         A5 (I2C SCL)    ├───────►│ SCL              │
 │         D2 (Ext INT0)   │◄───────┤ INT              │
 └─────────────────────────┘        │ XDA, XCL, AD0    │ (desconectados)
                                    └──────────────────┘
```

### Tabela de Ligações

| Origem (Nano) | Destino | Tipo de Sinal | Finalidade Técnica |
|---|---|:---:|---|
| **A4** | MPU6050 **SDA** | Bidirecional I2C | Linha serial de dados (*Serial Data Line*), fixa no canal I2C nativo do Nano |
| **A5** | MPU6050 **SCL** | Saída I2C | Linha serial de relógio (*Serial Clock Line*), operando em modo rápido a 400 kHz |
| **D2** | MPU6050 **INT** | Entrada Digital | Vetor de interrupção externa de hardware (`INT0`). Dispara o cálculo a cada medição |
| **5V** | MPU6050 **VCC** | Alimentação | O módulo GY-521 possui um regulador linear de baixa queda (LDO, *Low Dropout*) de 3,3 V integrado |
| **GND** | MPU6050 **GND** | Referência | Retorno de corrente e plano de referência de sinal lógico do sensor |
| **D9** | MX1508 **IN1** | Saída PWM | Modulação PWM gerada pelo Timer 1 de hardware para sentido direto (frente) |
| **D10** | MX1508 **IN2** | Saída PWM | Modulação PWM gerada pelo Timer 1 de hardware para sentido reverso (ré) |
| **VIN** | Chave $\rightarrow$ Bateria **(+)** | Alimentação | Entrada do regulador interno do Nano (suporta 7 a 12 V; baterias 2S fornecem 7,4 a 8,4 V) |
| **GND** | MX1508 **(−)** e Bateria **(−)** | Referência | **Terra comum unificado obrigatório** entre fonte de potência e controle lógico |

### Cuidados Elétricos e Imunidade a Ruídos (EMI)

1. **Limite de Tensão do MX1508**: A tensão máxima absoluta suportada pelo circuito integrado MX1508 é de **10 V**. Utilize exclusivamente baterias de 2 células de lítio (2S, 8,4 V quando plenamente carregadas). A conexão de baterias 3S (12,6 V) destruirá o estágio de transistores de efeito de campo metal-óxido-semicondutor (MOSFET, *Metal-Oxide-Semiconductor Field-Effect Transistor*) da ponte H.
2. **Desacoplamento de Baixa Impedância**: Solde o capacitor eletrolítico de **100 µF** diretamente sobre os terminais de entrada `+` e `−` do driver MX1508. Durante as reversões rápidas do motor, a corrente indutiva transitória gera afundamentos e picos de tensão (*voltage dips/spikes*) que causam reinicializações por subtensão (*brownout reset*) no microcontrolador.
3. **Filtro de Escovas do Motor**: Solde um capacitor cerâmico de **100 nF (código 104)** diretamente entre os terminais positivo e negativo da carcaça do motor DC. O centelhamento mecânico das escovas internas atua como uma antena geradora de interferência eletromagnética (EMI, *Electromagnetic Interference*), que frequentemente corrompe pacotes no barramento I2C e trava a comunicação com a IMU.
4. **Isolamento de Chicotes**: Mantenha os fios do barramento I2C (`A4`/`A5`) e de interrupção (`D2`) o mais curtos possível e fisicamente afastados dos condutores de alta corrente que vão do MX1508 ao motor.
5. **Comportamento em Cabo USB**: Ao plugar o cabo USB no computador com a chave de bateria desligada, o Arduino Nano inicializará normalmente com 5 V lógicos, mas o motor não terá força mecânica para se mover (alimentação ausente no terminal de potência). Isso é normal.

---

## Arquitetura de Controle e Firmware

```
 ┌─────────────────────────────────────────────────────────────────────────────┐
 │                      MPU6050 (Amostragem a 200 Hz)                          │
 │  Termina conversão de aceleração e giroscópio ──► Pulso de 50 µs em INT     │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │ (Interrupção Externa D2 / INT0)
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │             Arduino Nano: ISR captura timestamp exato (micros)              │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │                Leitura Direta I2C sem Bibliotecas (400 kHz)                 │
 │       Lê 14 registradores em sequência: acelX, acelY, acelZ, giroX...       │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │                     Fusão Sensorial (Filtro Complementar)                   │
 │   θ = 0.98 × (θ + ω_giro × Δt)  +  0.02 × atan2(-acelY, acelZ)              │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │  Ângulo Filtrado θ
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │                      Cálculo do Alvo Dinâmico e Erro                        │
 │  θ_alvo = θ_equilibrio + Termo_V (Correção do Laço de Velocidade sem Encoder)│
 │  erro   = θ_atual - θ_alvo                                                  │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │                     Malha de Controle PID de 3 Termos                       │
 │  • Termo P = Kp × erro                                                      │
 │  • Termo I += Ki × erro × Δt  (com saturação Anti-Windup rígida a ±120)     │
 │  • Termo D = Kd × ω_filtrada  (Direto do Giroscópio + Filtro IIR de 1ª ordem)│
 │                                                                             │
 │  comando_pid = clamp(Termo P + Termo I + Termo D, -255, +255)               │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │               Condicionamento Não Linear e Proteção do Motor                │
 │  1. Curva Cúbica de Resposta:  y = 255 × ((1 - c)·x + c·x³)                 │
 │  2. Rampa de Aceleração (Slew Rate):  |Δu| ≤ rampa_motor × Δt               │
 │  3. Compensação de Zona Morta (Deadband): map(u, 1, 255, pwm_minimo, 255)   │
 └──────────────────────────────────────┬──────────────────────────────────────┘
                                        │
 ┌──────────────────────────────────────▼──────────────────────────────────────┐
 │                  Saída PWM de Hardware (Timer 1: D9 / D10)                  │
 │                  Atua sobre o Driver MX1508 e Rodas                         │
 └─────────────────────────────────────────────────────────────────────────────┘
```

### 1. Ciclo Sincronizado por Interrupção de Hardware (200 Hz)

A maioria dos controladores amadores executa leituras baseadas em chamadas temporizadas `millis()` no loop principal. Esse modelo introduz variações irregulares no intervalo de amostragem (*timing jitter*), provocadas por envios seriais e processamento periférico.

Neste projeto, o ritmo de cálculo é determinado com precisão de quartzo pelo próprio hardware da IMU:
- O registrador de divisão de amostragem (`SMPLRT_DIV`, endereço `0x19`) é configurado em `4`. Com o filtro digital de hardware interno ativo (relógio base de 1 kHz), a frequência de conversão resulta em:

  $$f_{\text{amostragem}} = \frac{1000\text{ Hz}}{1 + \text{divisor}} = \frac{1000}{1 + 4} = 200\text{ Hz} \quad (\Delta t = 5\text{ ms})$$

- A cada término de conversão dos conversores analógico-digitais internos do sensor, o pino **INT** sobe para nível lógico alto em um pulso de 50 µs (`INT_PIN_CFG = 0x00`, `INT_ENABLE = 0x01`).
- O Arduino Nano recebe este sinal no pino **D2** através da interrupção externa `INT0` configurada para borda de subida (`RISING`). A rotina de serviço de interrupção (ISR, *Interrupt Service Routine*) apenas anota o carimbo de tempo exato em microssegundos com `micros()`.
- O `loop()` é liberado no instante preciso da chegada do pulso, garantindo que o intervalo $\Delta t$ utilizado nas integrações seja estritamente o tempo decorrido de hardware entre amostras, sem atrasos decorrentes de processamento de tela ou serial.
- **Cão de Guarda por Software (*Watchdog*)**: Se o pino de interrupção deixar de pulsar por mais de 50 ms ou 10 ciclos consecutivos (por exemplo, em caso de desconexão acidental do pino D2), o firmware desarma instantaneamente a ponte H, impedindo que o motor permaneça ligado em velocidade máxima.

### 2. Fusão Sensorial com Filtro Complementar

O acelerômetro e o giroscópio apresentam características espectrais opostas e complementares:

- **Acelerômetro**: Mede o vetor aceleração total (gravidade somada às acelerações inerciais de translação). A longo prazo, a gravidade aponta permanentemente para o centro da Terra, permitindo calcular a inclinação absoluta sem acumular erro:
  $$\theta_{\text{acc}} = \operatorname{atan2}(-\text{acelY}, \text{acelZ}) \times \frac{180}{\pi}$$
  Entretanto, qualquer vibração do motor ou tranco nas rodas adiciona ruído severo de alta frequência ao vetor medido.
- **Giroscópio**: Mede a velocidade angular pura de rotação ($\omega_x = \text{giroX} / 65{,}5$). É extremamente rápido e imune a vibrações lineares de translação. Contudo, ao ser integrado numericamente ao longo do tempo ($\int \omega \, dt$), o pequeno desvio estático inevitável de zero (*bias/drift*) acumula erro linearmente, fazendo o ângulo estimado "escorregar" até o robô tombar.

O **Filtro Complementar** combina ambos em ponto flutuante a cada ciclo de 5 ms:

$$\theta_k = \alpha \cdot \big(\theta_{k-1} + \omega \cdot \Delta t\big) + (1 - \alpha) \cdot \theta_{\text{acc}}$$

Com o ganho padrão configurado em $\alpha = 0{,}98$ (`peso_giroscopio`), a constante de tempo de corte $\tau$ é calculada por:

$$\tau = \frac{\alpha \cdot \Delta t}{1 - \alpha} = \frac{0{,}98 \times 0{,}005\text{ s}}{0{,}02} \approx 0{,}245\text{ s}$$

Isso significa que flutuações rápidas (com períodos inferiores a 0,25 s) são rastreadas fielmente pelo giroscópio, enquanto perturbações e desvios de frequência mais lenta que 0,25 s são continuamente corrigidos pela gravidade do acelerômetro.

### 3. Algoritmo de Controle PID

A malha PID determina a intensidade e o sentido do comando enviado à ponte H:

#### Convenção de Sinais
- Ângulo positivo ($\theta > 0$): robô inclinado tombando para a **frente**.
- Comando positivo ($u > 0$): rodas tracionando para a **frente** (acelerando para passar por baixo do centro de massa).
- Por essa razão, a definição de erro no firmware é:

  $$\text{erro} = \theta_{\text{atual}} - \theta_{\text{alvo}}$$

  Com isso, os três ganhos ($K_p$, $K_i$ e $K_d$) assumem valores positivos naturais.

#### Formulação dos Termos
1. **Termo Proporcional ($P$)**:
   $$P = K_p \cdot \text{erro}$$
   Responde proporcionalmente ao módulo da inclinação instantânea. Restaura a força contra a gravidade.
2. **Termo Integral ($I$) com Anti-Windup e Transferência Suave**:
   $$I \leftarrow \operatorname{clamp}\big(I + K_i \cdot \text{erro} \cdot \Delta t, \ -120, \ +120\big)$$
   Elimina o erro de regime estacionário quando o centro de gravidade não coincide perfeitamente com a vertical teórica. A saturação rígida em $\pm 120$ unidades de PWM (*anti-windup clamping*) impede que o integrador acumule valores gigantescos quando o robô é segurado com a mão. Além disso, a multiplicação por $K_i$ ocorre antes da soma: mudar o $K_i$ em tempo real via terminal não gera solavancos na atuação (*bumpless parameter transfer*).
3. **Termo Derivativo ($D$) sem Ruído de Diferenciação**:
   $$D = K_d \cdot \omega_{\text{giro}}$$
   Em malhas genéricas, o termo D é aproximado pela diferença finita $(e_k - e_{k-1}) / \Delta t$, o que amplifica dramaticamente o ruído de quantização dos sensores. Como o ponto de equilíbrio é fixo, a derivada da inclinação $\frac{d\theta}{dt}$ é fisicamente a própria **velocidade angular $\omega$ medida diretamente pelo giroscópio**, garantindo um termo amortecedor extremamente limpo e estável.

---

### 4. Quatro Técnicas Avançadas de Condicionamento de Atuação

O sinal de saída do PID puro passa sequencialmente por quatro estágios de condicionamento dinâmico antes de chegar aos transistores de potência. Todas as quatro técnicas iniciam desabilitadas no boot do microcontrolador (o robô comporta-se como uma malha PID pura) e podem ser ativadas e ajustadas independentemente a quente via terminal:

$$\text{PID puro} \longrightarrow \big[\text{Filtro no D}\big] \longrightarrow \big[\text{Laço de Velocidade}\big] \longrightarrow \big[\text{Curva Cúbica}\big] \longrightarrow \big[\text{Rampa de Aceleração}\big] \longrightarrow \text{Motor}$$

```
                ┌──────────────────────────────────────────────────────────┐
                │             COMANDO DO PID (-255 a +255)                 │
                └────────────────────────────┬─────────────────────────────┘
                                             │
                        ┌────────────────────▼────────────────────┐
                        │   1. FILTRO NO TERMO D (IIR 1ª ordem)    │
                        │   Suaviza vibração mecânica em Kd        │
                        └────────────────────┬────────────────────┘
                                             │
                        ┌────────────────────▼────────────────────┐
                        │   2. LAÇO DE VELOCIDADE SEM ENCODER      │
                        │   Inclina o alvo para trás ao andar      │
                        └────────────────────┬────────────────────┘
                                             │
                        ┌────────────────────▼────────────────────┐
                        │   3. CURVA CÚBICA DO MOTOR               │
                        │   Suavidade no zero, força nos extremos  │
                        └────────────────────┬────────────────────┘
                                             │
                        ┌────────────────────▼────────────────────┐
                        │   4. RAMPA DE ACELERAÇÃO (Slew Rate)     │
                        │   Limita variação máxima de PWM por seg  │
                        └────────────────────┬────────────────────┘
                                             │
                        ┌────────────────────▼────────────────────┐
                        │        COMPENSAÇÃO DE ZONA MORTA         │
                        │   Mapeia 1..255 para pwm_minimo..255     │
                        └────────────────────┬────────────────────┘
                                             │
                                             ▼
                                  PINOS PWM DO ARDUINO
```

#### A. Filtro Passa-Baixas no Termo D (`usar_filtro_d`, `filtro_termo_d`)
O termo derivativo é essencial para frear o robô, mas reage a vibrações de alta frequência geradas pela folga das engrenagens plásticas. Esta técnica aplica um filtro digital passa-baixas de resposta ao impulso infinita (IIR, *Infinite Impulse Response*) de primeira ordem com frequência de corte configurável em Hertz ($f_c$):

$$\alpha_{\text{D}} = \frac{\Delta t}{\Delta t + \frac{1}{2\pi f_c}}$$

$$\omega_{\text{filtrada}} \leftarrow \omega_{\text{filtrada}} + \alpha_{\text{D}} \cdot \big(\omega_{\text{giro}} - \omega_{\text{filtrada}}\big)$$

Isso permite deixar o filtro de hardware do MPU6050 mais aberto (menos atraso de fase na inclinação e no termo P), atenuando seletivamente apenas a vibração que perturba o termo D.

#### B. Laço de Realimentação de Velocidade sem Encoder (`usar_laco_velocidade`, `kv`)
Um robô equilibrista sem sensores de rotação nas rodas (*encoders*) que monitore apenas a inclinação tende a derivar: se for perturbado para a frente, ele acelera para recuperar o equilíbrio, mas continua avançando em velocidade constante até atingir o limite mecânico dos motores e cair.

O laço de velocidade implementa um observador dinâmico de estados. A velocidade de avanço é estimada pela integração de primeira ordem do próprio comando de tensão entregue ao motor, considerando a constante mecânica de tempo do motor TT ($\tau_{\text{motor}} = 0{,}3\text{ s}$):

$$v_{\text{est}} \leftarrow v_{\text{est}} + \frac{\Delta t}{\Delta t + 0{,}3} \cdot \big(u_{\text{motor}} - v_{\text{est}}\big)$$

Quando o robô detecta que está se deslocando para a frente com velocidade estimada positiva ($v_{\text{est}} > 0$), o algoritmo inclina dinamicamente o ângulo alvo para trás ($\theta_{\text{alvo}} = \theta_{\text{equilibrio}} - K_v \cdot v_{\text{est}}$, saturado em $\pm 10^\circ$). Como o robô precisa se inclinar na direção oposta para frear, essa mudança força uma desaceleração natural, fazendo o robô estacionar no mesmo ponto em vez de fugir indefinidamente.

#### C. Curva Cúbica de Resposta do Motor (`usar_curva`, `curva_motor`)
A relação linear clássica entre o cálculo do PID e a saída de PWM tende a ser excessivamente agressiva em pequenas oscilações ou fraca em quedas iminentes. Esta técnica mapeia o comando normalizado $x = \frac{|u|}{255} \in [0, 1]$ através de um polinômio cúbico parametrizado por $c \in [0, 1]$:

$$y = (1 - c) \cdot x + c \cdot x^3$$

Para $c = 0$, a resposta é puramente linear. Para valores típicos como $c = 0{,}5$, a curva torna-se muito suave próxima de zero inclinação (evitando tremor nas proximidades do ponto de equilíbrio), ao mesmo tempo em que preserva 100% da potência máxima ($y = 1$) quando o robô sofre uma perturbação severa e precisa de torque total para não cair.

#### D. Rampa de Aceleração / Limitador de Taxa de Variação (`usar_rampa`, `rampa_motor`)
Limita a derivada temporal do comando entregue à ponte H (*slew-rate limiter*). A variação entre dois ciclos sucessivos não pode ultrapassar:

$$|\Delta u| \le R \cdot \Delta t$$

onde $R$ é a taxa de rampa em unidades de PWM por segundo (padrão de 1500 unidades/s). Essa taxa impede mudanças instantâneas de sentido de giro de $-255$ para $+255$, eliminando impactos violentos nas engrenagens da caixa de redução e atenuando surtos de corrente transitória que sobrecarregam as baterias.

---

### 5. Compensação da Zona Morta do Motor (Deadband)

Motores de corrente contínua com caixas de engrenagens sofrem de atrito estático significativo. Valores baixos de PWM (abaixo de ~30 ou 40) apenas produzem um zumbido audível nas bobinas sem gerar torque suficiente para vencer o atrito e iniciar a rotação.

Para garantir resposta mecânica imediata ao menor comando corretivo, o código implementa a compensação da zona morta:

```cpp
int pwm = map(forca, 1, PWM_MAXIMO, pwmMinimo, PWM_MAXIMO);
```

Qualquer comando de controle não nulo ($|u| \ge 1$) é matematicamente expandido para a faixa útil real entre `pwmMinimo` e `255`. A transição em torno de zero torna-se linearizada e o robô responde com suavidade mesmo em perturbações minúsculas de fração de grau.

---

## Interface de Terminal Interativa (pid-robot)

Em vez de enviar comandos manualmente linha a linha pelo Monitor Serial tradicional, o repositório inclui a ferramenta de terminal [`ferramentas/pid-robot`](ferramentas/pid-robot). 

Trata-se de uma interface em modo texto (TUI, *Terminal User Interface*) completa, de alta taxa de atualização, escrita em Python 3 puro utilizando exclusivamente módulos da biblioteca padrão (`termios`, `select`, `fcntl`, `tty`). **Não requer instalação de nenhum pacote externo (`pip`)**.

<div align="center">
<pre>
┌─────────────────────────────────────────────────────────────────────────────┐
│ pid-robot — Ajuste ao vivo do Robô Equilibrista              porta: /dev/ttyUSB0 │
├─────────────────────────────────────────────────────────────────────────────┤
│  Controle                                                                   │
│  ► Kp (proporcional)       [░░░░░░░░░░██████████░]  20.00   ● confirmado    │
│    Ki (integral)           [░░░░░░░░░░░░░░░░░░░░]    0.00   ● confirmado    │
│    Kd (derivativo)         [░░░░░░░░░░████░░░░░░]   0.800   ● confirmado    │
│    Ângulo de equilíbrio    [──────────●─────────]   -1.20°  ● confirmado    │
│    PWM mínimo              [░░░░░░████░░░░░░░░░░]      40   ● confirmado    │
│                                                                             │
│  Suavização do motor                                                        │
│    Filtro no termo D       [░░░░░░████░░░░░░░░░░]   25.0 Hz ○ desligado     │
│    Laço de velocidade      [░░░░░░░░░░░░░░░░░░░░]   0.020   ○ desligado     │
│    Curva de resposta       [░░░░░░██████████░░░░]    0.50   ○ desligado     │
│    Rampa do motor          [░░░░░░░░████░░░░░░░░]  1500     ○ desligado     │
│                                                                             │
│  Sensor MPU6050                                                             │
│    Peso do giroscópio      [░░░░░░░░░░░░░░██████]   0.980   ● confirmado    │
│    Divisor de amostragem   [░░░░██░░░░░░░░░░░░░░]       4   (200 Hz / 5 ms) │
│    Filtro passa-baixas     [░░░░░░████░░░░░░░░░░]       3   (DLPF: 42 Hz)   │
├─────────────────────────────────────────────────────────────────────────────┤
│  Ângulo: -1.23°   Alvo: -1.20°   P: -0.6   I: 0.0   D: 0.2   Motor: 0       │
├─────────────────────────────────────────────────────────────────────────────┤
│  Kp: Ganho proporcional. Quanto maior, mais força o motor faz ao inclinar. │
│  Teclas: ↑/↓ seleciona · ←/→ altera · Espaço liga técnica · q sai          │
└─────────────────────────────────────────────────────────────────────────────┘
</pre>
</div>

### Como Executar

No terminal, execute:

```bash
# Execução direta com autodetecção da porta serial (/dev/ttyUSB* ou /dev/ttyACM*):
python3 ferramentas/pid-robot

# Ou informando explicitamente o dispositivo serial:
python3 ferramentas/pid-robot --porta /dev/ttyUSB0
```

Se preferir invocar a ferramenta a partir de qualquer diretório, crie um link simbólico no seu diretório de utilitários de sistema:

```bash
ln -s "$PWD/ferramentas/pid-robot" ~/repos/scripts/pid-robot
```

### Tabela de Teclas e Comandos

| Tecla | Ação na Interface |
|:---:|---|
| `↑` `↓` | Navega entre os parâmetros de controle, suavização e sensor |
| `←` `→` | Incrementa ou decrementa o parâmetro no passo normal |
| `+` `-` | Ajuste fino: incrementa ou decrementa em $1/10$ do passo normal (valores inteiros andam de 1 em 1) |
| `PgUp` `PgDn` | Ajuste rápido: incrementa ou decrementa em $10\times$ o passo normal |
| `Espaço` | Liga ou desliga instantaneamente a técnica de suavização selecionada (envio imediato) |
| `0` a `9` e `-` | Modo de edição numérica direta: digite o valor exato desejado e pressione `Enter` |
| `Enter` | Envia o valor do parâmetro selecionado ao microcontrolador |
| `e` | Envia todos os parâmetros com alterações pendentes em lote |
| `u` | Desfaz alterações pendentes e restaura a tela para os últimos valores confirmados |
| `a` | Alterna o modo de envio automático (*auto-send* ativo a cada toque de tecla) |
| `m` | Executa o comando `marcar_equilibrio`: define o ângulo atual como o novo zero de equilíbrio |
| `t` | Liga ou desliga o fluxo contínuo de telemetria serial |
| `c` | Libera a porta serial temporariamente para permitir compilação e upload de novo sketch via Arduino IDE |
| `q` ou `Esc` | Encerra o programa com segurança |

### Recursos da Interface

- **Persistência Automática**: Ao enviar qualquer alteração, o estado é gravado automaticamente em formato JSON (*JavaScript Object Notation*) no arquivo `~/.config/pid-robot/ultimo-envio.json`. 
- **Tratamento do Reset por DTR**: Quando a porta serial USB é aberta, o sinal DTR (*Data Terminal Ready*) provoca o reset automático por hardware do Arduino Nano. A interface aguarda o tempo do bootloader (~1 s) e da calibração estática do giroscópio (~2 s), consulta os valores do microcontrolador e reaplica automaticamente o último conjunto salvo de parâmetros.
- **Painel de Ajuda em Tempo Real**: Na parte inferior da tela, um painel exibe uma explicação didática do parâmetro selecionado, recalculando grandezas em tempo real com base no valor na tela (por exemplo, constante de tempo do filtro complementar em milissegundos e frequência de corte em Hertz).
- **Exportação Direta para o Código C++**: Ao sair do `pid-robot` com a tecla `q`, o utilitário imprime no terminal o bloco de código C++ pronto para ser copiado e colado nas declarações iniciais de [`robo_equilibrista.ino`](robo_equilibrista/robo_equilibrista.ino), consolidando permanentemente a sintonia encontrada.

---

## Calibração e Sintonia Prática Passo a Passo

Siga rigorosamente a ordem metodológica abaixo para obter estabilidade perfeita:

### 1. Verificação de Sinais com o Robô no Ar
1. Carregue o sketch no Arduino Nano.
2. Inicie o `pid-robot` ou abra o Monitor Serial a **115200 baud** (com terminação configurada para "Nova Linha").
3. Mantenha o robô imóvel no ar por 2 segundos durante a inicialização para que a calibração de repouso do giroscópio seja concluída (o LED pisca durante o processo).
4. **Sentido do ângulo**: Incline o robô para a frente com a mão. O valor de `angulo` na telemetria deve ficar **positivo**. Caso fique negativo, defina `INVERTER_SENTIDO_DO_ANGULO = true` no início do sketch.
5. **Sentido de rotação do motor**: Com o robô mantido suspenso na vertical, incline-o levemente para a frente: as rodas devem girar para a **frente** (na direção da queda, buscando ficar embaixo do chassi). Se girarem para trás, defina `INVERTER_SENTIDO_DO_MOTOR = true` (ou inverta a ligação dos dois fios do motor no borne do driver).

### 2. Ponto de Equilíbrio Estático
1. Coloque o robô sobre uma superfície plana e nivelada.
2. Segure-o suavemente com os dedos no ponto físico exato onde ele não tende a tombar para nenhum dos lados (equilíbrio mecânico natural).
3. Pressione a tecla `m` no `pid-robot` ou envie o comando `marcar_equilibrio` pelo Monitor Serial. O valor medido torna-se a nova referência de erro zero.

### 3. Ajuste do PWM Mínimo (Zona Morta)
1. Configure temporariamente `kp 5`, `ki 0`, `kd 0` e `pwm_minimo 0`.
2. Segure o robô levemente inclinado com a mão e aumente gradualmente o patamar (`pwm_minimo 20`, `pwm_minimo 30`, `pwm_minimo 40`...).
3. O valor ideal é o menor número inteiro no qual as rodas vencem o atrito estático da caixa de redução e começam a girar de forma contínua, sem engasgos ou zumbidos parados.

### 4. Sintonia Metódica da Malha PID
1. Zere o integrador e o derivativo: configure `ki 0` e `kd 0`.
2. **Sintonia do Ganho Proporcional ($K_p$)**:
   - Aumente $K_p$ progressivamente (ex.: 10, 15, 20, 25...).
   - Coloque o robô no chão soltando-o do ponto de equilíbrio. O objetivo nesta etapa é fazer o robô reagir com vigor à inclinação, entrando em uma **oscilação periódica contínua e sustentada** para a frente e para trás em torno do centro de massa.
3. **Sintonia do Ganho Derivativo ($K_d$)**:
   - Comece a elevar $K_d$ aos poucos (ex.: 0.4, 0.6, 0.8, 1.0...).
   - O termo derivativo age como um amortecedor viscoso. Continue subindo $K_d$ até que a oscilação induzida pelo $K_p$ desapareça e o movimento fique amortecido.
   - *Atenção*: Se os motores começarem a emitir um zumbido de alta frequência ou vibrarem intensamente, reduza o $K_d$ em cerca de 15% (passou do ponto de estabilidade).
4. **Sintonia do Ganho Integral ($K_i$)**:
   - Se o robô consegue se equilibrar por vários segundos mas tende a derivar lentamente para um lado até atingir o fim da sala ou cair, confira primeiro o ponto de equilíbrio estático (`angulo_equilibrio`).
   - Se o centro de massa estiver ajustado, acrescente um valor pequeno de $K_i$ (ex.: 5 a 20). O integrador eliminará o pequeno desvio angular persistente de regime contínuo.

### 5. Ativação dos Módulos de Suavização
Com o robô já operando de forma estável, ative as técnicas na seguinte sequência para refinar a estabilidade:
1. **Filtro no Termo D**: Ligue `usar_filtro_d 1` com frequência de corte em `25` Hz. Isso suaviza o tremor nas caixas de redução plásticas.
2. **Laço de Velocidade**: Ligue `usar_laco_velocidade 1` com ganho `kv 0.01` a `0.02`. Observe como o robô passa a frear ativamente ao ganhar velocidade, mantendo-se confinado em uma área de poucos centímetros no chão.
3. **Curva Cúbica**: Ligue `usar_curva 1` com `curva_motor 0.5`. Isso confere maciez excepcional quando o robô está perfeitamente nivelado.
4. **Rampa**: Ligue `usar_rampa 1` com limite em `1500` a `3000` unidades/s para mitigar picos de consumo de corrente da bateria.

---

## Referência Completa de Comandos Seriais

A comunicação opera a **115200 baud** com terminação em nova linha (`\n` ou `\r\n`). O parser não diferencia maiúsculas de minúsculas (`KP 20` equivale a `kp 20`).

### Comandos de Controle e Sintonia

| Comando Serial | Parâmetro | Faixa Típica | Descrição e Efeito Técnico |
|---|:---:|:---:|---|
| `kp <valor>` | Ganho $K_p$ | `5.0` a `60.0` | Ganho proporcional da malha de inclinação. Define a intensidade de torque por grau de desvio |
| `ki <valor>` | Ganho $K_i$ | `0.0` a `80.0` | Ganho integral. Elimina o erro de regime permanente estático. Saturação interna em $\pm 120$ |
| `kd <valor>` | Ganho $K_d$ | `0.1` a `3.0` | Ganho derivativo. Atua diretamente sobre a velocidade angular da IMU, amortecendo oscilações |
| `angulo_equilibrio <valor>` | Ângulo (graus) | `-5.0` a `+5.0` | Ângulo de inclinação correspondente ao centro de massa em repouso estático |
| `marcar_equilibrio` | — | — | Captura a inclinação instantânea e define-a como novo `angulo_equilibrio` |
| `pwm_minimo <valor>` | PWM inteiro | `0` a `100` | Limiar inferior de zona morta para vencer o atrito estático da caixa de engrenagens |
| `angulo_queda <valor>` | Ângulo (graus) | `5.0` a `80.0` | Limiar de segurança. Se o desvio exceder este valor, o firmware desarma o motor |
| `peso_giroscopio <valor>` | Fator $\alpha$ | `0.90` a `0.999` | Ponderação do filtro complementar. Controla a taxa de convergência para o acelerômetro |
| `usar_filtro_d <0\|1>` | Booleano | `0` ou `1` | Habilita (1) ou desabilita (0) o filtro passa-baixas IIR de primeira ordem no termo derivativo |
| `filtro_termo_d <valor>` | Frequência (Hz) | `1.0` a `150.0` | Frequência de corte em Hertz para o filtro exclusivo do termo derivativo |
| `usar_laco_velocidade <0\|1>`| Booleano | `0` ou `1` | Habilita (1) ou desabilita (0) o laço dinâmico de inclinação por velocidade estimada |
| `kv <valor>` | Ganho $K_v$ | `0.0` a `0.5` | Graus de inclinação do alvo para trás por unidade de velocidade de avanço estimada |
| `usar_curva <0\|1>` | Booleano | `0` ou `1` | Habilita (1) ou desabilita (0) a resposta cúbica não linear de comando |
| `curva_motor <valor>` | Coeficiente | `0.0` a `1.0` | Peso do termo cúbico ($0 = \text{linear}$, $1 = \text{puramente cúbico}$) |
| `usar_rampa <0\|1>` | Booleano | `0` ou `1` | Habilita (1) ou desabilita (0) o limitador de taxa de variação de aceleração de comando |
| `rampa_motor <valor>` | Taxa (PWM/s) | `50` a `20000` | Máxima variação permitida de PWM por segundo |
| `telemetria` | — | — | Alterna o envio periódico da linha de telemetria serial a cada 100 ms |
| `valores` | — | — | Imprime a listagem completa com todos os parâmetros atuais gravados na memória |
| `ajuda` | — | — | Exibe o menu compacto com a sintaxe de todos os comandos aceitos |

### Comandos de Registradores de Hardware do MPU6050

Estes comandos escrevem diretamente nos registradores internos da IMU através do barramento I2C, reconfigurando a eletrônica em tempo de execução sem exigir reinicialização do microcontrolador:

| Comando Serial | Registrador | Faixas Aceitas | Efeito no Hardware |
|---|:---:|:---:|---|
| `divisor_amostragem <n>` | `SMPLRT_DIV` (`0x19`) | `1` a `19` | Configura o número de amostras internas descartadas antes de disparar o pino INT. A taxa em Hz segue a fórmula $f = \frac{1000}{1 + n}$ (`1` = 500 Hz / 2 ms; `4` = 200 Hz / 5 ms; `9` = 100 Hz / 10 ms; `19` = 50 Hz / 20 ms) |
| `filtro_passa_baixas <n>` | `CONFIG` (`0x1A`) | `1` a `6` | Configura o filtro passa-baixas digital de hardware (DLPF, *Digital Low-Pass Filter*). Reduz o ruído de vibração nas medições (`1` = 188 Hz / atraso de 1,9 ms; `2` = 98 Hz / 2,8 ms; `3` = 42 Hz / 4,8 ms; `4` = 20 Hz / 8,3 ms; `5` = 10 Hz / 13,4 ms; `6` = 5 Hz / 18,6 ms) |
| `escala_acelerometro <g>` | `ACCEL_CONFIG` (`0x1C`)| `2`, `4`, `8`, `16` | Ajusta o fundo de escala de aceleração em múltiplos de $g$. O código arredonda valores intermediários para a escala mais próxima (`2 g` = 16384 LSB/g, mais sensível; `4 g` = 8192 LSB/g, maior tolerância a batidas mecânicas) |

### Formato da Telemetria

Quando ativada, a telemetria é emitida a cada 100 ms em formato chave-valor estruturado:

```text
angulo:-1.23,angulo_equilibrio:0.00,termo_P:-24.6,termo_I:0.0,termo_D:3.1,termo_V:0.00,comando_pid:-21,comando_motor:-21
```

Esse padrão é diretamente interpretado pelo **Plotter Serial** nativo da Arduino IDE (atalho `Ctrl + Shift + L`), permitindo a visualização gráfica em tempo real das curvas de inclinação, esforços proporcionais, ação derivativa e comandos de atuação.

---

## Diagnóstico e Resolução de Problemas

| Sintoma Observado | Causa Mais Provável | Procedimento de Correção |
|---|---|---|
| **LED 13 piscando rápido (10 Hz) sem parar ao ligar** | Falha de inicialização ou ausência de resposta da IMU no barramento I2C | 1. Verifique as conexões de alimentação `5V` e `GND` do módulo GY-521.<br>2. Confira as linhas I2C: `SDA` deve ir no pino `A4` e `SCL` no pino `A5` do Nano.<br>3. Verifique se o pino `AD0` da IMU está desconectado ou em `GND` (endereço padrão `0x68`). |
| **Mensagem: "Falha: o MPU6050 parou de avisar pelo INT"** | O microcontrolador não está recebendo os pulsos de interrupção externa | 1. Confira a continuidade do fio elétrico que conecta o pino `INT` da IMU ao pino digital `D2` do Arduino Nano.<br>2. Verifique se há solda fria ou folga na conexão do conector fêmea. |
| **Robô acelera bruscamente na direção da queda e tomba de imediato** | Sentido do comando do motor ou do cálculo angular está invertido | 1. Suspenda o robô no ar e incline-o para a frente: se as rodas girarem para trás, altere `INVERTER_SENTIDO_DO_MOTOR = true` no sketch ou inverta os dois fios do motor no borne `MOTOR-A` do MX1508.<br>2. Se a leitura de ângulo ficar negativa ao inclinar para a frente, altere `INVERTER_SENTIDO_DO_ANGULO = true`. |
| **O ângulo na telemetria "escorrega" continuamente com o robô parado** | O robô sofreu vibração física durante a calibração de inicialização do giroscópio | O giroscópio calibra o desvio estático nos primeiros 2 segundos após ligar. Mantenha o robô estático e perfeitamente imóvel ao ligar a chave ou reiniciar. |
| **Arduino Nano reinicia ou trava no momento exato em que os motores aceleram** | Queda abrupta de tensão na alimentação lógica (*brownout reset*) | 1. Meça a tensão do conjunto de baterias 18650 (recarregue se estiver abaixo de 7,0 V nominais).<br>2. Certifique-se de que o capacitor eletrolítico de **100 µF** está soldado diretamente entre os pinos `+` e `−` da ponte H MX1508.<br>3. Verifique se o **terra comum (GND)** entre o driver MX1508 e o Arduino Nano está conectado com fio de bitola adequada. |
| **Leituras do sensor apresentam saltos espúrios ou barramento I2C trava ao acionar motores** | Ruído eletromagnético de comutação gerado pelas escovas metálicas do motor TT | 1. Solde um capacitor cerâmico de **100 nF** diretamente sobre os terminais metálicos do motor DC.<br>2. Afaste fisicamente o chicote de fios do I2C (`A4`/`A5`) e de interrupção (`D2`) dos fios de potência do motor. |
| **Robô oscila em alta frequência emitindo um zumbido estridente nos motores** | Ganho derivativo ($K_d$) excessivamente elevado ou amplificação de ruído | 1. Reduza o valor de $K_d$.<br>2. Habilite a técnica `usar_filtro_d 1` com frequência de corte em `20` a `25` Hz.<br>3. Suba o filtro digital de hardware da IMU com `filtro_passa_baixas 4`. |
| **Robô oscila lentamente em ondas largas e suaves de grande amplitude** | Ganho proporcional ($K_p$) muito baixo ou excesso de ganho integral ($K_i$) | 1. Reduza temporariamente o $K_i$ para `0`.<br>2. Eleve gradualmente o ganho $K_p$ até que o robô apresente rigidez suficiente para se manter ereto. |

---

## Estrutura do Repositório

```text
robo_equilibrista_arduino_nano/
├── README.md                           # Documentação técnica completa do projeto
├── robo_equilibrista/
│   └── robo_equilibrista.ino           # Firmware do robô em C++ nativo para Arduino Nano
├── ferramentas/
│   └── pid-robot                       # Interface interativa de terminal (TUI) em Python 3 puro
├── estrutura_CAD/
│   ├── README.txt                      # Especificações de montagem física e créditos do modelo CAD
│   ├── LICENSE.txt                     # Licença Creative Commons CC BY-SA 4.0 da estrutura mecânica
│   ├── files/                          # Arquivos de malha 3D em formato STL prontos para fatiamento
│   │   ├── Base_v40.stl                # Berço inferior com encaixe sob pressão para o motor TT
│   │   ├── Clip_v40.stl                # Presilha snap-fit para travamento da IMU MPU6050
│   │   ├── MidLevel_v40.stl            # Andar intermediário para acomodação da ponte H MX1508
│   │   ├── UpperNano_v40.stl           # Andar superior com berço para Arduino Nano e baterias 18650
│   │   └── UpperESP32C3_v40.stl        # Variante superior opcional para placa ESP32-C3 Super Mini
│   └── images/                         # Registro fotográfico e renderizações dos níveis mecânicos
│       ├── assembled.jpg               # Fotografia do robô montado em funcionamento real
│       ├── MPU6050.jpg                 # Fotografia do detalhe de fixação do sensor inercial
│       ├── MidLevel.jpg                # Fotografia da plataforma intermediária e chave geral
│       ├── Nano.jpg                    # Fotografia da plataforma de controle com Arduino Nano
│       └── lower.jpg                   # Fotografia da base inferior com motor e rodas instaladas
└── docs/
    ├── pinagem.png                     # Diagrama elétrico completo de conexões (tema claro)
    ├── pinagem-escuro.png              # Diagrama elétrico completo de conexões (tema escuro)
    ├── pinagem.html                    # Documento HTML autônomo do esquema de pinagem
    ├── pinagem-escuro.html             # Documento HTML do esquema elétrico em tema escuro fixo
    ├── pinagem-dois-motores.png        # Diagrama elétrico da variante para dois motores (tema claro)
    ├── pinagem-dois-motores-escuro.png # Diagrama elétrico da variante para dois motores (tema escuro)
    ├── pinagem-dois-motores.html       # Documento HTML da variante com dois motores independentes
    └── pinagem-dois-motores-escuro.html# Documento HTML da variante com dois motores em tema escuro
```

---

## Créditos e Licença

- **Estrutura Mecânica 3D**: Projeto mecânico original desenvolvido por **Mczapla** no Thingiverse ([thing:7091364](https://www.thingiverse.com/thing:7091364)), disponibilizado sob os termos da licença internacional [Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0)](https://creativecommons.org/licenses/by-sa/4.0/).
- **Firmware e Ferramentas**: Código de controle em C++ ([`robo_equilibrista.ino`](robo_equilibrista/robo_equilibrista.ino)) e utilitário interativo de terminal ([`pid-robot`](ferramentas/pid-robot)) desenvolvidos sob licença de código aberto, concebidos com foco em transparência matemática, rigor de sincronismo por hardware e ausência de dependências proprietárias.
