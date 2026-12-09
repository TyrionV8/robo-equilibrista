# Terminal PID

`pid-robot` ajusta ao vivo o controlador PID (proporcional-integral-derivativo) do robô pela
USB, numa interface de texto no terminal. Mostra cada parâmetro com uma barra, explica o que
ele faz com os valores atuais e desenha a telemetria enquanto o robô se equilibra.

<img src="captura-terminal.png" alt="pid-robot no terminal: lista de parâmetros com barras, descrição do parâmetro escolhido e telemetria do ângulo e dos termos do PID" width="100%">

É um único arquivo em Python 3, só com a biblioteca padrão: não precisa de `pip`. Funciona
em Linux e macOS (usa `termios`).

```bash
python3 terminal-pid/pid-robot
```

```bash
python3 terminal-pid/pid-robot --porta /dev/ttyUSB0
```

Sem `--porta`, ele usa a última porta usada ou a primeira encontrada (`/dev/ttyUSB*` ou
`/dev/ttyACM*`). Ao abrir a porta, o Nano reinicia e calibra o giroscópio; o programa espera
cerca de 4 s antes de pedir os valores.

## Teclas

| Tecla | Ação |
|---|---|
| `↑` `↓` | Escolhe o parâmetro |
| `←` `→` | Ajusta pelo passo do parâmetro; `+` `-` ajustam um décimo do passo; `PgUp` `PgDn`, dez vezes |
| `0`–`9`, `Enter` | Digita um valor e envia (`-` troca o sinal) |
| `Espaço` | Liga ou desliga a técnica da linha: filtro no termo D, laço de velocidade, curva ou rampa |
| `e` · `u` | Envia todos os valores · volta ao último envio |
| `a` | Liga ou desliga o envio automático a cada ajuste |
| `m` | Marca o ângulo atual como equilíbrio |
| `t` | Liga ou desliga a telemetria |
| `c` | Libera a porta (para gravar o firmware sem fechar o programa) ou reconecta |
| `q` | Sai e imprime os últimos valores enviados como código C++, pronto para colar no firmware |

Cada valor enviado é guardado em `~/.config/pid-robot/ultimo-envio.json` e reaplicado na
próxima conexão.

## Protocolo

O programa conversa com o [firmware](../arduino-nano/firmware/robo_equilibrista/robo_equilibrista.ino)
por comandos de texto (`kp 20`, `valores`, `marcar_equilibrio`) e lê três tipos de linha:

```text
# kp=20.00  ki=0.00  kd=0.800  angulo_equilibrio=0.00  ...  telemetria=ligada
# ok kp=22.00
angulo:-1.23,angulo_equilibrio:0.00,termo_P:-24.6,termo_I:0.0,termo_D:3.1,termo_V:0.00,comando_pid:-21,comando_motor:-21
```

A primeira lista todos os ajustes (ao ligar e com o comando `valores`), a segunda confirma
cada mudança e a terceira é a telemetria, dez vezes por segundo. Se o formato mudar no
firmware, este programa precisa mudar junto. O mesmo protocolo é usado pelo
[monitor web](../monitor-web/) e servirá à versão [STM32](../stm32/).
