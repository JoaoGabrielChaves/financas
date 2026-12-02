# Bancos automáticos + Google Sheets (≈ 30 minutos, uma vez só)

Como fica funcionando:

```
Bancos ──Open Finance──► Meu Pluggy ──► função "financas" (Supabase) ──► App (fila "A revisar")
                                                    │
                                                    └──► Google Sheets (a cada 15 min)
```

- As transações das contas e cartões entram sozinhas no app como **“A revisar”**. Você confere a categoria uma vez e o app aprende: da próxima vez, a mesma loja já vem classificada.
- **Nada entra duplicado.** Isso vale para o que você já lançou à mão, para extratos que se sobrepõem e para transferências entre suas contas, que aparecem nos dois extratos.
- **Pagamento de fatura** vira transferência conta → cartão, não despesa. **Compras parceladas** vão para *Cartões e parcelas*.
- A planilha do Google recebe tudo o que está no app e recalcula painéis e projeções sozinha.

---

## 1. Atualizar o app no GitHub

No repositório `financas`, clique em *Add file → Upload files*. Arraste **todo o conteúdo da pasta `pwa`** de novo (os arquivos novos substituem os antigos) e clique em *Commit changes*. Em 1 a 2 minutos o app atualiza.

## 2. Criar a função no Supabase

1. No Supabase: **Edge Functions → Deploy a new function → Via Editor**.
2. Nome: `financas` (exatamente assim).
3. Apague o exemplo, cole **todo** o conteúdo do arquivo `supabase/functions/financas/index.ts` e clique em **Deploy function**.
4. Abra a função e vá em **Details** (ou *Settings*). **Desligue** *Enforce JWT verification* / *Verify JWT* e salve. A função confere o seu login sozinha.
5. Em **Edge Functions → Secrets**, crie:

   | Nome | Valor |
   |---|---|
   | `SB_SECRET_KEY` | a **Secret key** (`sb_secret_…`) de *Project Settings → API Keys* |

   É aqui, e só aqui, que a secret key é usada. Ela fica guardada no servidor do Supabase e nunca vai para o app nem para a planilha.
6. No app, abra **Ajustes → Bancos e integrações → Testar configuração**. Deve aparecer “✓ A função financas está no ar”.

## 3. Conectar os bancos (Meu Pluggy, gratuito)

1. Entre em **meu.pluggy.ai**, crie a conta e conecte cada banco. A autorização acontece pelo Open Finance, dentro do app do próprio banco. O plano grátis permite até 5 conexões e cada autorização vale 1 ano.
2. Entre em **dashboard.pluggy.ai** com o **mesmo login**:
   - Em **Aplicações**, crie uma aplicação se não houver nenhuma, e copie o **Client ID**.
   - Gere o **Client Secret** e copie. Ele aparece uma vez só e vale 180 dias; depois disso, gere outro e atualize o secret no Supabase.
3. Ainda no dashboard: **Aplicações → sua aplicação → Demo → Conectar Conta** → escolha **MeuPluggy** (não o seu banco) → entre com a conta do Meu Pluggy.
   - Cada banco conectado vira um **item**. Em *Itens Conectados*, copie o **Item ID** de cada um.
   - Se MeuPluggy não aparecer na lista, ative em *Customização → Conectores → Conectores Diretos → Pessoal*.
4. No Supabase, em **Edge Functions → Secrets**, crie mais dois:

   | Nome | Valor |
   |---|---|
   | `PLUGGY_CLIENT_ID` | o Client ID |
   | `PLUGGY_CLIENT_SECRET` | o Client Secret |

5. No app, em **Ajustes → Bancos e integrações → + Conexão bancária**:
   - Coloque um nome (ex.: “Nubank”) e cole o **Item ID**.
   - Clique em **Buscar contas desta conexão**.
   - Para cada conta ou cartão do banco, escolha em qual conta do app ela deve cair, ou **Criar no app**.
   - Salve e confirme **Buscar transações agora**.
   - Repita para cada banco.

> **Conta PJ (CNPJ):** a Pluggy não documenta se o Meu Pluggy aceita conta de empresa. Tente conectar. Se não der, use a importação de extrato (próximo item), que funciona com qualquer conta.

**Quando o app busca:**
- **Ao abrir o app**, se a última busca foi há mais de 6 horas.
- **Sempre que você clicar em “Buscar transações agora”.**
- **Sem precisar abrir o app:** clique em **Busca automática (agendamento)**. O app gera o secret `CRON_SECRET` e o SQL já preenchidos; é só criar o secret e rodar o SQL. Assim a busca roda às 6h, 12h e 18h.

O Meu Pluggy atualiza os dados dos bancos uma vez por dia, então uma compra pode levar até 24 horas para aparecer.

## 4. Importar extrato (alternativa sem configurar nada)

Em **Ajustes → Bancos e integrações → Importar extrato**:
- Escolha a conta ou o cartão e selecione o arquivo **OFX** ou **CSV** baixado do banco.
- O app mostra uma prévia antes de importar. Se as despesas aparecerem como receitas, marque *Inverter sinais*.
- Pode importar arquivos que se sobrepõem: o que já entrou é ignorado.

## 5. Revisar

O **Painel** mostra o alerta “Importados do banco para revisar”. Toque nele, ou vá em **Lançamentos → A revisar**.

- Abra cada lançamento, ajuste tipo, categoria e origem e clique em **Salvar e marcar revisado**.
- Se houver outros parecidos na fila, o app oferece aplicar a mesma classificação a eles.
- Se você **renomear** a descrição (ex.: “UBER *TRIP” → “Uber”), as próximas importações já chegam com o novo nome. Isso também faz a previsão de **Recorrentes** reconhecer o pagamento.
- Pró-labore, distribuição de lucros e aportes: mude o tipo para **Transferência**, com a categoria correspondente. Da próxima vez o app já classifica assim.

## 6. Google Sheets

1. Envie o arquivo **`Sistema_Financeiro_PF_PJ.xlsx`** para o Google Drive. Abra com o Google Planilhas e vá em **Arquivo → Salvar como Planilhas Google**.
2. Na planilha convertida: **Extensões → Apps Script**. Apague o código que estiver lá, cole todo o conteúdo de `google-sheets/Codigo.gs` e **salve** (ícone de disquete).
3. Volte à planilha e recarregue a página. Vai aparecer o menu **Finanças**.
4. No app: **Ajustes → Bancos e integrações → Gerar chave da planilha**. Copie o endereço da função e a chave; a chave aparece uma vez só.
5. Na planilha: **Finanças → Configurar**, cole os dois e autorize.
   - O Google avisa que o app “não foi verificado” porque o script é seu. Clique em *Avançado → Acessar projeto*.
6. Aceite a **atualização automática a cada 15 minutos**.

A planilha passa a ser um **espelho do app**. Faça as edições no app, porque o que você mudar à mão nas áreas de lançamentos e cadastros da planilha é substituído na próxima atualização. Painéis, projeções e resumos continuam calculando normalmente.

Se perder a chave ou quiser cortar o acesso: **Revogar** ou **Gerar nova chave** no app.

## 7. Abas por ano (formato da sua planilha pessoal)

A planilha abre nas abas **2026, 2027, 2028** e **Economia**, no mesmo formato da sua planilha antiga. Cada mês é um bloco com os dias de 1 a 31, as colunas Entrada, Saída, Diário e Saldo, os totais, a Saída Total e a Performance. As cores do saldo também são as mesmas. Tudo é preenchido sozinho a partir do app.

| Coluna | O que entra |
|---|---|
| **Entrada** | Receitas pessoais, pró-labore e distribuição de lucros |
| **Saída** | Despesas pessoais **fixas**, aportes na empresa e parcelas de cartão, no dia do vencimento da fatura |
| **Diário** | Despesas pessoais **variáveis**: mercado, Uber, iFood… |
| **Saldo** | Acumulado do ano, continuando de um ano para o outro |

- **Dias que já passaram:** mostram o que realmente aconteceu.
- **Dias futuros:** mostram a previsão, como você fazia à mão:
  - as contas recorrentes do app (salário, plano de saúde, assinaturas…);
  - os lançamentos em aberto;
  - no Diário, a **verba diária** (R$ 48,38). Para mudar esse valor, edite a célula **C20** da aba **13 Configurações**.
- **Aba Economia:** a economia do mês é a Performance (entradas − saídas − diário).

**Para importar o histórico da planilha antiga:** no app, vá em *Ajustes → Bancos e integrações → Importar histórico (.json)* e escolha o arquivo `historico-planilha-antiga.json`.
- Entra só o que é **anterior** à data de início do controle no app. Daí em diante, quem registra são os bancos.
- As contas fixas viram recorrentes para alimentar a previsão.

---

### Problemas comuns

| Mensagem | O que fazer |
|---|---|
| *A função "financas" ainda não foi criada* | Faça o passo 2 com o nome exatamente `financas`. |
| *Faça login no app de novo* | A verificação de JWT está ligada (passo 2.4) ou sua sessão expirou: saia e entre de novo. |
| *Falta o secret SB_SECRET_KEY* | Passo 2.5. |
| *A Pluggy recusou o Client ID/Secret* | Confira os secrets. O Client Secret expira em 180 dias. |
| Conexão com status `LOGIN_ERROR` | A autorização do banco venceu (1 ano). Reconecte no Meu Pluggy. |
| Planilha: *Chave da planilha inválida* | Gere uma chave nova no app e use **Finanças → Configurar**. |
