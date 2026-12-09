# Monitor web do robô equilibrista

<img src="captura-monitor.png" alt="Monitor web no modo simulador: circuito do Arduino Nano com MPU6050 e MX1508, vista lateral do robô, sinais PWM e termos do PID" width="100%">

Interface gráfica local para acompanhar em tempo real o circuito elétrico e a malha de controle proporcional-integral-derivativa (PID) do robô equilibrista baseado em **Arduino Uno** ou **Arduino Nano** (ATmega328P), unidade de medição inercial (**IMU**, *Inertial Measurement Unit*) **MPU6050 (GY-521)** e driver ponte H **MX1508**.

Compatível diretamente com o protocolo serial a **115200 baud** do firmware [`robo_equilibrista.ino`](../arduino-nano/firmware/robo_equilibrista/robo_equilibrista.ino). Não requer instalação de bibliotecas externas: utiliza apenas a biblioteca padrão do Python 3 e um navegador moderno.

---

## O que a interface mostra em tempo real

- **Diagrama elétrico interativo (SVG animado a 60 FPS)**:
  - Alternância instantânea entre **Arduino Uno** e **Arduino Nano** e entre **2 motores** (padrão: Motor A em `D9`/`D10` e Motor B em `D3`/`D11`) e **1 motor** (eixo duplo em `D9`/`D10`).
  - **LED interno `L` (`D13`)**, LEDs `TX`/`RX` da USB e LED `ON` acompanhando o estado real da placa (calibrando, equilibrando, caído ou falha).
  - **Barramento I²C** (*Inter-Integrated Circuit*, 400 kHz em `A4`/`A5`) e **linha de interrupção `INT → D2`** animados na frequência real configurada (`divisor_amostragem`), destacando automaticamente o fio em vermelho caso o firmware reporte falha no sensor ou na interrupção.
  - **Driver MX1508 com esquema interno da ponte H dupla**: mostra os transistores em condução nos canais `A` (`Q1..Q4`) e `B` (`Q5..Q8`) em tempo real e inverte a direção da corrente nos fios `MOTOR-A` e `MOTOR-B`.
  - **Motores DC TT e rodas** girando no sentido e na intensidade proporcionais à modulação por largura de pulso (**PWM**, *Pulse-Width Modulation*) já corrigida pela zona morta (`pwm_minimo`).
  - **Inspetor técnico**: clicar em qualquer placa, capacitor, bateria ou fio exibe a função elétrica e as grandezas medidas ao vivo.
- **Vista lateral física do robô**: exibe a inclinação medida ($\theta$, em graus), o alvo efetivo (`angulo_equilibrio + termo_V`, em graus), a zona de rearme ($\pm 3^\circ$), os limites de queda ($\pm\text{angulo\_queda}$), o giro da roda e o vetor de força.
- **Sinais PWM (`D9` e `D10`) e decomposição PID**: exibe as ondas quadradas de 0 a 5 V com ciclo ativo em `%`, tensão média estimada em volts (`V`) e barras divergentes dos termos `P`, `I`, `D` e `V`.
- **Osciloscópio de telemetria**: gráfico contínuo multicanal com pausa e seleção independente de curvas (`Ângulo`, `Alvo`, `Motor`, `PID bruto` e `Termo D`).
- **Ajuste ao vivo, console serial e exportação C++**: altera todos os 18 parâmetros do firmware em tempo real, permite liberar a porta serial sem fechar o programa para gravar pela Arduino IDE e gera o bloco C++ pronto para colar no sketch.
- **Modo simulador físico**: reproduz a dinâmica de um pêndulo invertido e o mesmo algoritmo PID do firmware para testar empurrões, inclinações manuais e falhas de sensor sem depender da placa conectada.

---

## Uso direto no navegador (Windows, Linux, macOS — sem instalar nada)

A versão web está hospedada no GitHub Pages e usa a **Web Serial API** diretamente pelo navegador:

- **Endereço:** https://tyrionv8.github.io/robo-equilibrista/
- **Navegadores compatíveis com USB:** Google Chrome, Microsoft Edge, Brave ou Opera.
- **Passos:** abra o endereço acima, plugue o Arduino na USB e clique em **Conectar USB** (funciona em Windows `COM*`, Linux `/dev/ttyUSB*`/`/dev/ttyACM*` e macOS; o modo **Simulador** funciona em qualquer navegador).

---

## Executáveis portáteis (`.exe` para Windows e binário Linux)

O workflow [`build-executables.yml`](../.github/workflows/build-executables.yml) gera o executável único `monitor-robo-equilibrista.exe` (Windows, com `pyserial` embutido) e o binário `monitor-robo-equilibrista-linux`. Eles ficam na página de [versões publicadas](https://github.com/TyrionV8/robo-equilibrista/releases): basta baixar e executar, sem instalar Python. Uma tag `monitor-web-v*` gera uma versão nova.

---

## Requisitos e execução local via Python

- Python **3.10+** (nenhum pacote via `pip` é necessário no Linux; no Windows, `pyserial` é usado como alternativa caso `termios` não exista).
- Navegador web moderno (Chrome, Chromium ou Firefox).

### Iniciar conectado ao Arduino USB

A partir da raiz do repositório:

```bash
python3 monitor-web/robo_visual.py
```

O servidor local sobe em `http://127.0.0.1:8765`, abre a interface no navegador e conecta-se automaticamente à primeira porta serial disponível (`/dev/ttyUSB*` ou `/dev/ttyACM*`) a 115200 baud.

### Opções da linha de comando

| Opção | Função |
|---|---|
| `--porta /dev/ttyUSB0` | Fixa o dispositivo serial utilizado |
| `--web-port 8765` | Define a porta HTTP local (use `0` para escolha automática) |
| `--simular` | Inicia no modo simulador físico sem abrir a porta serial |
| `--janela-app` | Abre em janela dedicada sem abas (Google Chrome / Chromium) |
| `--sem-navegador` | Inicia apenas o servidor sem abrir o navegador automaticamente |

---

## Pinagem monitorada (Uno e Nano — ATmega328P)

| Pino Arduino | Destino | Sinal e grandeza |
|---|---|---|
| **A4** / **A5** | MPU6050 `SDA` / `SCL` | Barramento I²C a 400 kHz (endereço `0x68`) |
| **D2** | MPU6050 `INT` | Interrupção externa `INT0` em $f_s = \frac{1000}{1 + \text{divisor}}$ Hz (padrão 200 Hz) |
| **5V** / **GND** | MPU6050 `VCC` / `GND` | Alimentação lógica de 5 V (módulo GY-521 regula para 3,3 V) |
| **D9** (`~`) / **D10** (`~`) | MX1508 `IN1` / `IN2` | Saídas PWM do Timer 1 (490 Hz): Motor A (`D9` = frente, `D10` = ré) |
| **D3** (`~`) / **D11** (`~`) | MX1508 `IN3` / `IN4` | Saídas PWM do Timer 2 (490 Hz): Motor B (`D3` = frente, `D11` = ré) na variante de 2 motores |
| **D13** | LED interno `L` | Aceso = equilibrando; piscando = calibrando/falha; apagado = caído |
| **VIN** / **GND** | Bateria 2S `+` / `−` | 7,4 V nominais (8,4 V máx.) via chave geral; terra comum obrigatório |

### Variáveis e unidades exibidas

- $\theta$ (`angulo`): ângulo de inclinação do chassi em graus (`°`); positivo = inclinado para a frente.
- $\omega$ (`velocidade_angular`): velocidade angular estimada em graus por segundo (`°/s`).
- $K_p$, $K_i$, $K_d$: ganhos proporcional (`cmd/°`), integral (`cmd/(°·s)`) e derivativo (`cmd/(°/s)`).
- $K_v$: ganho do laço de velocidade em graus por unidade de comando (`°/cmd`).
- `PWM`: valor inteiro de `0` a `255`, ciclo ativo em `%` e tensão média estimada em volts (`V`).

---

## Estrutura do repositório

```text
monitor-web/
├── robo_visual.py          # Entrada CLI e inicialização do servidor/navegador
├── backend/
│   ├── protocolo.py        # Definições do firmware, parser serial e cálculos elétricos
│   ├── serial_bridge.py    # Leitura/escrita serial (termios) e publicação SSE
│   ├── simulador.py        # Simulador físico de pêndulo invertido + malha PID
│   └── servidor.py         # Servidor HTTP local e endpoint Server-Sent Events
├── web/
│   ├── index.html          # Estrutura da interface
│   ├── styles.css          # Tema técnico escuro e claro
│   └── js/
│       ├── circuit.js      # Circuito elétrico SVG animado (Uno/Nano) + inspetor
│       ├── robot_view.js   # Vista lateral física do robô em Canvas 2D
│       ├── scope.js        # Ondas PWM (D9/D10) e osciloscópio multicanal
│       └── app.js          # Estado SSE, controles de sintonia e console serial
└── tests/
    └── test_protocolo.py   # Testes unitários (unittest)
```

---

## Testes

A partir da pasta `monitor-web/`:

```bash
python3 -m unittest discover -s tests -v
```

---

## Licença

MIT — consulte [LICENSE](../LICENSE).
