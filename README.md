# R9 Hub

Central da operação comercial do R9: lançamento e consulta de vendas, metas (importadas do Power BI e distribuídas por peso), desempenho e ranking da equipe, planejamento de tarefas, repositório de mensagens, comparador de preços da concorrência e ferramentas de relatório (Bom Dia Captação, Relatório Semanal e Coordenação).

Feito com **React 19 + Vite + TypeScript + Tailwind CSS 4**, com banco, login e tempo real no **Supabase**. Publicado na **Vercel**.

## Rodar na sua máquina

Precisa do Node.js 20 ou mais novo.

```bash
npm install
npm run dev        # abre em http://localhost:3000
```

Sem configuração, o app usa o projeto Supabase oficial. Para usar outro banco (por exemplo, um de testes), copie `.env.example` para `.env.local` e preencha.

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento. |
| `npm run build` | Gera o site final em `dist/`. |
| `npm run typecheck` | Confere os tipos (TypeScript em modo rígido). |
| `npm test` | Roda os testes automáticos (`src/**/*.test.ts`). |
| `npm run check` | Tipos + testes. Rode antes de publicar. |
| `npm run test:py` | Testes do leitor de PDFs do Power BI (`scripts/test_*.py`, precisa de Python). |
| `npm run bot:build` | Gera `api/whatsapp.js` (bot de WhatsApp) a partir de `server/whatsappWebhook.ts`. |
| `npm run empacotar` | Gera o `app.zip` para publicar, **sem** `.env`, `node_modules`, `dist` e `__pycache__`. |

## Publicar

A Vercel publica a partir desta pasta: ela instala as dependências com o `package-lock.json` (npm) e roda `vite build`. O `vercel.json` faz toda rota cair no `index.html`. Mantenha um lockfile só: ao instalar ou atualizar pacote, use `npm install` e publique o `package-lock.json` junto.

Para mandar o projeto como arquivo, gere o pacote com `npm run empacotar`. Não compacte a pasta à mão: o `scripts/.env` tem segredos e não pode ir junto.

O `xlsx` (SheetJS) vem do CDN oficial da SheetJS (`cdn.sheetjs.com`), porque a versão do npm parou na 0.18.5, que tem falhas de segurança conhecidas.

Mudanças no banco **não** vão junto: rode o SQL novo no Supabase antes de publicar a versão que depende dele (veja [supabase/README.md](supabase/README.md)).

### Configuração de login no Supabase

Em **Authentication → URL Configuration**:

- **Site URL:** o endereço do site publicado (ex.: `https://seu-dominio.com`).
- **Redirect URLs:** inclua `https://seu-dominio.com/redefinir-senha` (e `http://localhost:3000/redefinir-senha` para testar na sua máquina).

Se o domínio mudar, atualize os dois. Sem a página na lista de Redirect URLs, o link do e-mail de senha cai na página inicial (o site ainda reconhece e abre a tela de senha nova, mas o certo é cadastrar).

O texto do e-mail fica em **Authentication → Email Templates → Reset Password** (pode traduzir; mantenha o `{{ .ConfirmationURL }}`).

## Organização do código

```
src/
  main.tsx, App.tsx        entrada; login → aguardando autorização → painel
  context/                 AuthContext (sessão, perfis, autorização) e SalesContext (vendas)
  components/
    dashboard/             R9Dashboard (menu e abas) e Início
    sales/                 planilha de Vendas, Fechamento Diário, lançar/editar venda
    performance/           Desempenho (funil oficial: Inscritos, Mat Fin, Mat Acad)
    ranking/               Ranking semanal/mensal
    admin/                 Gerenciar Equipe, Gerenciar Metas (goalManagement/), Importar Metas (goalImport/)
    prices/                Comparador de Preços; consulta/ = Consulta de Preços de Cursos (vendedores)
    messages/              Repositório de Mensagens
    auth/                  login, cadastro, aguardando autorização
    tools/                 Ferramentas: Gerador Bom Dia Captação, Relatório Semanal (relatorioSemanal/) e Coordenação (coordenacao/)
    common/                peças usadas em várias telas (tela de erro, área de soltar arquivo)
  planner/                 Planejamento (calendário, rotina da semana, balanço, tags)
    components/planner/    dados (usePlannerData), ações (usePlannerActions) e blocos da tela
    components/taskDetail/ janela de uma tarefa: estado, visão do consultor e do admin
    services/              leitura/gravação de tarefas, cadastros, tags e equipe
  hooks/                   dados compartilhados entre telas: useExcelGoals (metas do Excel da tela Importar Metas),
                           usePdfGoals (M.FIN de official_funnel_snapshots, a mesma tabela do Desempenho), useUnitRanking, usePeriodDeadlines
  lib/                     regras sem tela (testáveis):
    supabase.ts            conexão única com o banco
    supabasePages.ts       ler todas as linhas em páginas de 1000 e o cache de 5 minutos dos hooks
    localCache.ts          o que fica guardado no navegador (fila offline, perfis, metas)
    dates.ts               datas no fuso local
    saleOptions.ts         produtos, modalidades, turnos, FDI e campos obrigatórios da venda
    saleStyles.ts          cores das FDI
    salesQuery.ts          filtros da planilha de Vendas aplicados no banco
    salesMapper.ts         linha do banco ⇄ venda do app
    saleValidation.ts      oportunidade duplicada, data da venda
    goalImport*.ts         leitura e gravação das metas do Power BI
    goalWeights.ts         distribuição das metas por peso
    goalProgress.ts, saleCycle.ts   cálculos de metas e do ciclo da venda
    funnel.ts              funil oficial da página de Desempenho
    priceComparison*.ts    leitura e comparação da planilha da concorrência
    coursePrices*.ts       Consulta de Preços: leitura da planilha TD, valores, texto e link do WhatsApp (sem tela, para o futuro bot)
    bomDia.ts              números do Bom Dia (M.FIN de cada BU) pela importação diária
    relatorioSemanal/      Relatório Semanal: dados do sistema (fromSystem), PowerPoint (pptxFill, pptxXml) e gráfico da curva
    coordenacao*.ts        regras e .zip dos relatórios da Coordenação
    readSheetRows.ts, simpleXlsx.ts   ler planilha/CSV e gerar .xlsx simples
    cells.ts               número e data de uma célula de planilha (preços e metas)
    text.ts, download.ts   tirar acentos; baixar arquivo gerado no navegador
    errors.ts              texto de erro
    dbTypes.ts             formato das linhas lidas do banco (tarefas, metas, comparador...)
supabase/                  scripts do banco e a ordem de execução
server/                    bot de WhatsApp (webhook); api/whatsapp.js é gerado dele (npm run bot:build)
docs/                      guias (bot-whatsapp.md: como ligar o bot na Meta e na Vercel;
                           mapa-importacoes.html: de onde vem e para onde vai cada dado importado)
scripts/
  run-tests.mjs            executor dos testes (usa o esbuild que já vem com o Vite)
  empacotar.mjs            gera o app.zip sem segredos
  run_daily_import.py      importação diária dos PDFs do Power BI (ver "Importação diária" abaixo)
  comum.py                 .env, console e pastas, usados pelos scripts da importação
  baixar_outlook.py        baixa do Outlook os PDFs do dia (1º passo da importação; --listar só mostra)
  parse_bi_pdf.py          leitura dos PDFs (Funil de Captação e Ranking Unidades)
  supabase_writer.py       gravação no Supabase
  reprocessar_funil.py     regrava as etapas do funil a partir dos PDFs em processados/ (histórico do D-7)
  conferir_pdfs.py         mostra tudo o que a importação gravaria de uma pasta de PDFs, sem gravar nada
  gerar_token_importacao.py  cria o token de acesso restrito da importação
```

### Convenções

- **Datas:** use `lib/dates.ts` (inclusive no nome de arquivos baixados: `todayLocalIso()`). Nunca `toISOString().slice(0, 10)` para "hoje": em Brasília, depois das 21h já é o dia seguinte em UTC. Para comparar dias, compare textos `aaaa-mm-dd`.
- **Opções de venda** (modalidade, turno, FDI) só em `lib/saleOptions.ts`; cores só em `lib/saleStyles.ts`.
- **Erros:** `catch (err)` + `errorText(err, 'mensagem padrão')`.
- **Sem `any`:** dado vindo do banco recebe o tipo de `lib/dbTypes.ts` no ponto em que chega (`data as GoalDailyRow[]`).
- **Telas grandes** seguem o mesmo desenho: um hook com o estado e as ações (`useX`) e blocos da tela que recebem `st` (o resultado do hook).
- **Banco:** toda regra de segurança fica no Supabase (RLS e gatilhos). A tela só esconde botões; quem bloqueia é o banco.
- **Telas grandes** são carregadas sob demanda (`lazy` no `R9Dashboard`) e cada aba fica dentro de uma tela de erro.
- **Acentos e downloads:** `stripAccents` (`lib/text.ts`) e `downloadBlob`/`downloadCsv` (`lib/download.ts`); não reescreva em cada tela.
- **Leitura de relatório:** valor que não é número vira erro com o nome do arquivo, nunca zero silencioso.
- Comentários e textos em português.

## Funcionalidades

### Vendas & Operação
- **Venda sempre completa:** o formulário começa sem nada marcado (produto, FDI, modalidade, turno, parcela leve e bolsa). O turno é marcado sozinho quando só existe uma opção (EAD, Flex e Pós Digital são "Virtual"). O banco recusa venda nova incompleta.
- **Vendas:** filtros de período, consultor, produto, modalidade, FDI, turno e "Só as minhas" valem para todas as vendas. Exportar leva tudo o que foi filtrado. Venda nova aparece sem recarregar. Vendas antigas sem algum campo aparecem como "Falta preencher" e o filtro **Cadastros incompletos** lista essas vendas.
- **Fechamento Diário:** totais do dia por modalidade, FDI e consultor; "Copiar Fechamento" gera o texto para o WhatsApp.
- Uma oportunidade só pode ser lançada uma vez. Consultor pode lançar para colega; só o dono da venda ou um admin edita.

### Metas
- **Importar Metas:** os relatórios do Power BI (.xlsx/.csv) são arrastados de uma vez. Modalidade, período acadêmico e campus vêm do texto "Filtros aplicados" (célula A1). Há conferência "antes × depois" e alertas antes de gravar. A importação nova é gravada como rascunho e só substitui a anterior quando termina, então uma falha nunca apaga a vigente.
- **Metas por peso:** em Gerenciar Metas → Pesos por BU, cada consultor tem um % por BU (cada BU soma 100%; peso 0 = sem meta). A meta oficial de cada semana/mês é dividida pelos pesos com arredondamento que mantém a soma. Recalcula ao abrir a tela, ao salvar os pesos e após cada importação, só da semana/mês atual em diante. Editar o valor de alguém marca ajuste manual ("voltar ao peso" desfaz).
- Semanas são de segunda a domingo, cortadas no mês.

### Equipe e acesso
- Cadastro só com `@estacio.br` ou `@yduqs.com.br`; todo cadastro novo espera autorização de um admin.
- **Gerenciar Equipe:** Ativo, Fora do ranking (acessa, mas sai de ranking, desempenho e metas), Bloqueado (histórico mantido) e Aguardando autorização. Menu ⋯ por pessoa: editar nome, tornar admin/consultor, tirar/voltar ao ranking, bloquear/autorizar.
- No banco: só admin muda função ou acesso, ninguém bloqueia a si mesmo e o último admin não pode ser removido.
- **Esqueci minha senha** (no login): manda um link para o e-mail. O link abre `/redefinir-senha`, onde a pessoa cria a senha nova (mínimo 8 caracteres, com letras e números). Link expirado ou já usado mostra o aviso e deixa pedir outro. A resposta ao pedir o link é sempre a mesma, para não revelar quem tem cadastro.

### Planejamento
- **Tarefa** (cadastro, `tarefas_modelo`) × **execução** (`tarefas`, cada dia em que roda). O banco grava as execuções das próximas 8 semanas e renova todo dia.
- Todos criam tarefas (inclusive para colegas), com repetição e formulário; só quem criou ou um admin altera. Os responsáveis concluem e preenchem o formulário.
- Menu: Calendário (com a Fila de tarefas sem data), Minhas tarefas, Rotina da semana, Balanço da semana e Tags (admin).

### Consulta de Preços de Cursos
- Em **Ferramentas → Consulta de Preços** (`/ferramentas/consulta-precos`), feita para o celular: o vendedor busca o curso e toca em Turno → Modalidade → Unidade → Forma de ingresso. Só aparecem combinações que existem; opção única é marcada sozinha e o ingresso começa em Simplificado (coluna VEST da planilha).
- Valores da planilha TD: `MENSALIDADE INTEGRAL` e as colunas `OFERTA VEST/MSV/TE/REAB`. "169 CT" = R$ 169/mês; "179 1°S + 219 CT" = R$ 179 no 1º semestre e R$ 219 depois; "60% CT" = 60% sobre a integral. Curso repetido com código antigo (`COD_CURSO_ALTERADO = SIM`) só completa ingressos que o código atual não tem.
- **Possui bolsa extra?** abre % e nome da bolsa (vem preenchido com a `BOLSA NEGOCIACAO` da planilha) e aplica sobre o valor da oferta, no 1º semestre ou no curso todo.
- **Parcela Leve** (Sem / 1 / 2 / 3): as primeiras mensalidades saem por R$ 79 e a diferença para a integral (sem bolsa) é diluída até o fim do curso, como no regulamento (item 9.4): parcela = (integral − 79) × meses ÷ (duração em meses − meses). Ex.: Direito, R$ 2.164,52, 60 meses, Parcela Leve 3 → R$ 109,76 somados a cada mensalidade seguinte. Duração em meses = semestres da planilha × 6. Medicina não tem Parcela Leve. O IPCA anual não entra na conta.
- Nome do candidato (opcional) e telefone entram no texto; **Enviar no WhatsApp** abre `wa.me/55…` com a mensagem e **Copiar** copia. O texto pode ser ajustado à mão antes de enviar.
- Admin, em **Tabela e texto**: envia a planilha (lida no navegador, com resumo antes de publicar) e edita o modelo do texto com `{variáveis}` (lista em `TEMPLATE_VARIABLES`). Linha com variável vazia some. A data da última tabela aparece no topo.
- A última tabela fica guardada no aparelho: a tela abre na hora, mesmo com sinal fraco. Rótulos das formas de ingresso e acentos dos nomes de curso ficam em `lib/coursePrices.ts` (`INGRESS_TYPES`, `ACCENTED_WORDS`).
- **Bot de WhatsApp:** a mesma consulta por mensagem (API oficial da Meta, função da Vercel em `/api/whatsapp`). Como ligar: [docs/bot-whatsapp.md](docs/bot-whatsapp.md).
- PWA: "Adicionar à tela inicial" abre direto na Consulta (`public/manifest.webmanifest`). No celular o menu lateral começa recolhido.

### Comparador de Preços
- Importa a planilha da Análise da Concorrência (aba com "NOME DO CURSO"), recalculando as fórmulas que vêm sem valor. Bolsa composta (`65% 1ºS + 60% CT`) compara pelo 1º semestre.
- **Ofensa:** concorrente X% ou mais abaixo do nosso preço (padrão 8%, ajustável). Cada envio fica no histórico; reenviar na mesma semana substitui.
- Todos veem; só admin importa e muda o limite.

### Ferramentas
- **Gerador - Bom Dia Captação:** escolha o dia e baixe a arte em PNG. Não precisa subir PDF: os números (linha M.FIN do "Funil de Captação - Sava" de cada BU: meta até a data, realizado e meta final) vêm da importação diária do Power BI. BU Presencial = Presencial + Semi + Ao Vivo; BU Digital = funil da BU Digital (EAD, com o FLEX). Usa o período e a importação mais recentes até o dia escolhido; se ainda não houver a importação do dia, a tela avisa.
- **Relatório Semanal:** escolha a data da reunião e baixe o PowerPoint "Resultados de Captação" (`RESULTADOS_DIARIOS_R9_dd.mm.pptx`). Não precisa subir PDF: tudo sai do que a importação diária do Power BI já gravou (`supabase/relatorio-semanal-sistema.sql`). B.U. PRES. = Presencial + Semi + Ao Vivo e B.U. DIG. = EAD, no período mais novo de cada uma (importação de até 7 dias antes). Funil com INSC, M.FIN e M.ACAD (CLAS e SAVA saíram; a conversão do M.FIN é sobre os inscritos); ranking com a tabela inteira de unidades; curva sem AA-1. A importação do dia D traz o acumulado até D−1, então o valor de um dia na "Curva da semana" só aparece quando há as duas importações (do dia e do seguinte); a tela lista as que faltam e o comando `--data` para recuperar. A curva acumulada começa no 1º dia importado e vai até a data limite do período. Curva completa: o relatório usa a curva diária que a tela "Importar metas" já grava (o Excel da Curva Funil de cada modalidade, a importação ativa mais recente; BU = soma das modalidades). Com ela a "Curva da semana" sai com todos os dias (realizado até o último dia com venda) e a curva acumulada vai do começo ao fim do ciclo; sem ela, fica a curva da importação diária. Técnico com FIN. DOC e a tabela por curso. O Rank de boletos vem das vendas do site (mês da data da reunião, Graduação Total, mesmas regras do Ranking Mensal). O modelo fica em `src/assets/relatorio-semanal-modelo.pptx`: para mudar o visual, edite esse arquivo mantendo a ordem dos slides e os nomes das formas (Painel de Seleção do PowerPoint).
- **Coordenação - Desempenho de Cursos x Meta:** lê a planilha de indicadores (3º grupo de colunas) e gera a imagem com os cursos e coordenadores. As metas de fechamento provisórias e o fator de crescimento ficam em `lib/coordenacao.ts`.
- **Coordenação - Planilhas por Curso:** Classificados + Trancados/Abandono → um .zip com uma pasta por curso. CSV com `;` ou `,` é reconhecido sozinho. Os períodos aceitos (`PERIODOS_CLASSIFICADOS` em `lib/coordenacao.ts`) precisam ser atualizados a cada ciclo.
- Tudo é processado no navegador; nenhum desses arquivos é enviado ao banco.

### Importação diária (Power BI → Supabase)
Um script Python roda todo dia pelo Agendador de Tarefas do Windows: primeiro baixa do Outlook clássico (pasta de e-mail `Relatórios BI`) os PDFs que chegaram no dia, com o assunto do e-mail como nome (`baixar_outlook.py`; se o Outlook falhar, segue com o que já estiver na pasta), depois lê os PDFs da pasta, grava no Supabase e move cada PDF para `processados/` ou `erros/` (nome repetido ganha `_2`, `_3`...).

Cada execução grava um log em `<pasta>/logs/AAAA-MM-DD.log`. Se o Outlook falhar, algum PDF der erro ou nada for gravado no banco, aparece um aviso na tela com o motivo e a opção de abrir o log. Para refazer um dia que falhou com a data certa: `python scripts/run_daily_import.py --data AAAA-MM-DD`.

1. `pip install -r scripts/requirements-bi-import.txt`
2. Rode `supabase/automacao-token-importacao.sql` no Supabase e depois `python scripts/gerar_token_importacao.py` (cole a linha no `scripts/.env` e rode o INSERT que ele mostra).
3. Copie `scripts/.env.example` para `scripts/.env` e preencha.
4. Para conferir sem gravar: `python scripts/conferir_pdfs.py <pasta>`.

**Funil e Página de Desempenho:** a importação grava as etapas INSC, M.FIN e M.ACAD de cada funil numa tabela só, `official_funnel_snapshots` (`supabase/desempenho-funil.sql`). Os quadros oficiais da Home leem o M.FIN dali; se a gravação falhar, o PDF vai para `erros/`. A página mostra, por modalidade e por BU (BU Presencial = Presencial + Semi + Ao Vivo): AA / Meta / Atual, o que entrou nos últimos 7 dias, Meta Dia (Mat Fin igual à "Meta do dia" da home; Inscritos e Mat Acad pela subida da meta do Power BI) e Pacing (ritmo necessário até a data limite de cada período, cadastrada pelo admin na própria página). A mesma data limite vale para o "Ritmo nec." dos quadros oficiais da Home; sem ela, o quadro mostra "sem data limite". Para trazer o histórico dos PDFs já arquivados: `python scripts/reprocessar_funil.py` (`--simular` só lista).

**Relatório Semanal:** a importação também grava a etapa FIN. DOC do técnico e as tabelas inteiras do Ranking de Unidades e dos cursos do técnico (`bi_report_details`). Rode `supabase/relatorio-semanal-sistema.sql` uma vez antes; sem ele, o popup avisa que essas partes não foram gravadas (o resto segue normal).

O script usa só a chave pública + um token que só consegue gravar pelas funções de importação do banco. A chave `service_role` não é usada.
