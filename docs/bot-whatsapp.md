# Bot de WhatsApp — Consulta de Preços

O vendedor manda o nome do curso para o número do bot e escolhe, por botões e listas, turno → modalidade → unidade → forma de ingresso → Parcela Leve. O bot responde com o texto pronto (o mesmo modelo da tela do R9 Hub) para encaminhar ao candidato.

- **Dois bots, dois números, um endereço só:**
  - **Bot do R9** (número de sempre): só **Taquara** (`R9 - TAQUARA` e `POLO R9 - TAQUARA - RJ`), igual à tela do site.
  - **Bot das unidades** (segundo número, "Eu sou o *R9Hub*, o bot de preços da Estácio"): as **11 unidades da área**, 23 campus/polos da coluna F da TD (lista em `src/lib/priceUnits.ts`). Na pergunta da unidade aparece o nome curto (ex.: _Campo Grande (West)_) com o polo embaixo; com mais de 10 opções, a lista tem **Ver mais unidades**.
  - O `/api/whatsapp` vê qual número recebeu a mensagem (`metadata.phone_number_id`): o `WHATSAPP_AREA_PHONE_NUMBER_ID` vai para o bot das unidades; qualquer outro, para o do R9.
- **Planilha TD:** envie a do **Brasil todo**, como vem (≈80 MB). O site lê em partes, guarda só as unidades da lista e publica as duas: `offers` (Taquara) e `area_offers` (todas). Leva uns 15 segundos no computador.
- **Parcela Leve sem a coluna DURACAO na TD:** a duração vem da lista de durações (rode `supabase/duracao-cursos.sql` uma vez). Os 2 bots e o site usam a mesma.
- Usa a **API oficial da Meta** (WhatsApp Cloud API). Sem servidor ligado: roda como função da Vercel no próprio site (`/api/whatsapp`).
- Responde a **qualquer pessoa** que mandar mensagem para o número.
- Lê a tabela de preços ativa e o modelo do texto do Supabase (cache de 1 minuto). Publicou tabela nova na tela? O bot passa a usar em até 1 minuto.
- Não guarda conversa: cada botão carrega o que já foi escolhido. Se a tabela mudar no meio de uma conversa, o bot pede para recomeçar.
- Ordem das perguntas: curso → turno → modalidade → unidade → forma de ingresso → **bolsa extra** → Parcela Leve.
- Bolsa extra: dois botões, **Sem bolsa extra** ou **"✏️ Digitar % e nome"** (ex.: _15 Bolsa Indicação_). Depois do percentual, o bot pergunta se vale só no 1º semestre ou no curso todo. Só nesse último caso o bot guarda, por até 30 minutos, em que etapa a conversa parou (tabela `bot_pending_inputs`, chave = código do número, não o número). Texto sem percentual cancela a espera e vira busca de curso; _cancelar_ volta à pergunta da bolsa.
- **Data da tabela:** na primeira resposta do dia (horário de Brasília) para cada número, o bot manda antes "📅 Tabela de preços atualizada em ...". Para saber quem já recebeu hoje, guarda só o dia, com o mesmo tipo de código do número (tabela `bot_daily_seen`, apagado após 7 dias sem conversa).

## Arquivos

| Arquivo | O que é |
|---|---|
| `src/lib/whatsappBot.ts` | A conversa (sem tela, testável): o que responder a cada mensagem. |
| `server/whatsappWebhook.ts` | O webhook: confere a assinatura da Meta, lê a mensagem, busca a tabela, envia a resposta. |
| `api/whatsapp.js` | **Gerado** a partir do anterior por `npm run bot:build` (o `npm run empacotar` já roda). Não edite. |
| `supabase/bot-whatsapp.sql` | Função `bot_course_price_data()`: entrega ao bot só a tabela ativa e o modelo do texto. |
| `supabase/bot-unidades.sql` | Coluna `area_offers` e função `bot_course_price_data_area()` do bot das unidades. |
| `src/lib/priceUnits.ts` | Lista das unidades da área (nome da coluna F, nome curto, qual é Taquara). Para incluir ou tirar unidade, mexa só aqui. |
| `src/lib/xlsxStream.ts` | Leitor em partes do .xlsx gigante da TD. |

## Como ligar (uma vez)

### 1. Banco
No Supabase (projeto `wqdrybpjfvuzrnozomxa`), rode `supabase/bot-whatsapp.sql` no SQL Editor.

### 2. Site
Publique o `app.zip` novo. Confira que `https://SEU-SITE/api/whatsapp` responde **Forbidden** (é o esperado sem os parâmetros da Meta).

### 3. Meta (developers.facebook.com)
1. **Criar app** → tipo *Empresa/Business* → ligue a um portfólio empresarial (business.facebook.com) da unidade.
2. No app, adicione o produto **WhatsApp**. A Meta já dá um **número de teste**, que serve para testar com até 5 celulares cadastrados antes de ter o número real.
3. **Número do bot:** em *WhatsApp → Configuração da API → Adicionar número de telefone*. Use um chip novo que **não** esteja no app WhatsApp. Ele recebe um código por SMS ou ligação. Nome de exibição sugerido: *R9 Preços* (a Meta aprova o nome).
4. Anote o **ID do número de telefone** (Phone number ID), que aparece na mesma tela.
5. **Token permanente:** em *Configurações do negócio → Usuários do sistema*, crie um usuário do sistema (Admin), dê acesso ao app e à conta do WhatsApp e gere um token **sem expiração** com as permissões `whatsapp_business_messaging` e `whatsapp_business_management`. O token temporário da tela de teste expira em 24 h: não use em produção.
6. **Chave secreta do app:** em *Configurações do app → Básico → Chave secreta do app*.

### 4. Vercel (Settings → Environment Variables, ambiente Production)

| Variável | Valor |
|---|---|
| `WHATSAPP_TOKEN` | token permanente do passo 3.5 |
| `WHATSAPP_PHONE_NUMBER_ID` | ID do número do passo 3.4 |
| `WHATSAPP_VERIFY_TOKEN` | um texto qualquer inventado por você (ex.: `r9-precos-2026`) |
| `WHATSAPP_APP_SECRET` | chave secreta do passo 3.6 |
| `WHATSAPP_GRAPH_VERSION` | opcional; padrão `v23.0` |

Depois de salvar, faça **Redeploy** (as variáveis só valem em publicação nova).

### 5. Webhook (de volta na Meta)
*WhatsApp → Configuração → Webhook → Editar*:
- **URL de retorno:** `https://SEU-SITE/api/whatsapp`
- **Token de verificação:** o mesmo `WHATSAPP_VERIFY_TOKEN`
- Clique em **Verificar e salvar** e depois **assine o campo `messages`**.

### 6. Publicar o app da Meta
Enquanto o app estiver em modo *Desenvolvimento*, só os números de teste funcionam. Para atender qualquer pessoa, mude para **Publicado/Live**. A Meta pede uma URL de política de privacidade. A verificação do negócio pode ser exigida para o nome de exibição e para limites maiores de conversa.

### 7. Testar
Mande **oi** para o número do bot → ele pede o curso. Mande **direito** → siga os botões.

## Segundo número: bot das unidades

Mesmo app **R9 Hub**, mesma conta do WhatsApp e mesmo webhook. Não precisa de app, token nem webhook novos.

1. **Banco:** rode `supabase/bot-unidades.sql` no SQL Editor. **Não** rode de novo o `bot-whatsapp.sql`: ele voltaria a função do bot do R9 para a versão sem o valor da Parcela Leve.
2. **Tabela:** em Consulta de Preços → Tabela e texto, envie a TD do Brasil todo e publique. O resumo mostra as ofertas de Taquara e as do bot das unidades.
3. **Meta:** em *WhatsApp → Configuração da API → Adicionar número de telefone*, cadastre o chip novo (que não esteja no app WhatsApp) **na mesma conta do WhatsApp** do número atual. Confirme pelo SMS ou ligação e anote o **ID do número de telefone**. Nome de exibição: a Meta aprova.
   - Se o número aparecer com status *Pendente*, registre-o: no Graph API Explorer, `POST {id_do_numero}/register` com `messaging_product=whatsapp` e um `pin` de 6 dígitos inventado por você.
4. **Vercel:** acrescente `WHATSAPP_AREA_PHONE_NUMBER_ID` = o ID do passo 3 e faça **Redeploy**. As outras variáveis ficam como estão.
5. **Testar:** mande **oi** para o número novo. Ele responde "Eu sou o *R9Hub*...". Mande **oi** para o número antigo: continua o bot do R9, só com Taquara.

**Ligado em 18/12/2026:** +55 21 95928-2452, ID `1566931566495728`, na conta `1042471602204908` (Estácio Taquara 2), a mesma do número do R9.

**Erro #10 "Viewer cannot access the provided Paid Message Account":** o número foi parar numa "conta de mensagens" nova, separada. Ela fica sem forma de pagamento e o token não a enxerga. Atribuir ativos e gerar token novo não resolveram. A solução que funcionou:
1. Excluir o número dessa conta no Gerenciador do WhatsApp.
2. No Graph API Explorer, com o token do usuário do sistema e o método **POST**, chamar `{id_da_conta}/phone_numbers` com os parâmetros `cc` = 55, `phone_number` e `verified_name`.
3. Em seguida, chamar `{id_novo}/request_code` (`code_method` = SMS, `language` = pt_BR), `{id_novo}/verify_code` (`code`) e `{id_novo}/register` (`messaging_product` = whatsapp e `pin`).

Se o número novo ficar numa **outra** conta do WhatsApp (outro portfólio), essa conta também precisa do `POST {id_da_conta}/subscribed_apps`. O token do usuário do sistema também precisa de acesso a ela.

## Custos
As conversas abertas pelo vendedor (ele manda mensagem primeiro e o bot responde em até 24 h) são de serviço. Confira na página de preços da Meta se há cobrança para o seu país e volume. O bot nunca começa conversa sozinho.

## Problemas comuns
- **Onde olhar:** Vercel → Logs → **Request Logs** mostra toda chamada a `/api/whatsapp`. *Runtime Logs* só mostra as linhas `[whatsapp] ...` (erros).
- **Nenhum POST chega quando alguém manda mensagem (mas o "Teste" do webhook chega):** a conta do WhatsApp do número não está inscrita no app. No Graph API Explorer (app R9 Hub, permissão `business_management`): `GET {business_id}/owned_whatsapp_business_accounts` para achar o ID da conta do número (não a "Test WhatsApp Business Account") e depois `POST {id_da_conta}/subscribed_apps` → `success: true`.
- **Erro 130497 ("restricted from messaging users in this country"):** o número de teste americano (+1 555) não manda para números do Brasil. Use um número brasileiro.
- **Só chegam eventos de teste:** o app precisa estar **Publicado** (Política de Privacidade: `https://SEU-SITE/privacidade.html`).
- **Não responde, mas o POST aparece:** veja a linha em vermelho. Erro 401 = `WHATSAPP_APP_SECRET` errado. Erro do Graph 190 = token inválido ou expirado. `bot_course_price_data` não encontrada = rode `supabase/bot-whatsapp.sql`.
- **"Digitar % e nome" não entende o texto digitado:** procure nos Runtime Logs `não consegui guardar a espera da bolsa`. Rode de novo o `supabase/bot-whatsapp.sql` (ele cria `bot_pending_inputs`, `bot_pending_get` e `bot_pending_set`).
- **A data da tabela não aparece na 1ª mensagem do dia:** procure nos Runtime Logs `não consegui conferir a 1ª mensagem do dia` e rode de novo o `supabase/bot-whatsapp.sql` (ele cria `bot_daily_seen` e `bot_first_today`).
- **"A tabela de preços ainda não foi carregada":** rode `supabase/bot-whatsapp.sql` e confira que há tabela publicada na tela.
- **O número novo responde como o do R9 (só Taquara, "bot de preços do R9"):** `WHATSAPP_AREA_PHONE_NUMBER_ID` está vazio ou diferente do ID do número, ou faltou o Redeploy.
- **O número novo responde, mas só com Taquara:** procure nos Runtime Logs `bot das unidades sem bot_course_price_data_area` e rode `supabase/bot-unidades.sql`. Se não houver esse erro, a tabela ativa foi publicada antes do SQL: publique a TD de novo.
- **Publicar a tabela dá "Falta a coluna das ofertas do bot das unidades":** rode `supabase/bot-unidades.sql`.
- **Mudou a conversa?** Edite `src/lib/whatsappBot.ts`, rode `npm test` e `npm run empacotar`.
