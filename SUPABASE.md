# Configurar e publicar o app (≈ 15 minutos, tudo gratuito)

O app é um **PWA**: um site que se instala como aplicativo no computador e no celular.
Os dados ficam no **Supabase** (banco de dados na nuvem, plano gratuito) e sincronizam entre os aparelhos.
O site em si é hospedado no **GitHub Pages** (gratuito, com HTTPS — exigido para instalar no celular).

---

## 1. Criar o banco no Supabase

1. Acesse **supabase.com** → *Start your project* → crie a conta (pode entrar com o GitHub).
2. *New project*: escolha um nome (ex.: `financas`), crie uma senha de banco (guarde-a) e a região **South America (São Paulo)**.
3. Quando o projeto terminar de criar, abra **SQL Editor** → *New query*, cole todo o conteúdo do arquivo **`supabase.sql`** e clique em **Run**. Deve aparecer *Success*.
4. Abra **Project Settings → API** (ou *Connect*) e copie:
   - **Project URL** (ex.: `https://abcd1234.supabase.co`)
   - **Publishable key** (começa com `sb_publishable_…`; em projetos antigos, a *anon key* `eyJ…`)

   A chave *publishable* é pública por design: quem protege os dados é a regra de segurança (RLS) criada pelo `supabase.sql` — cada usuário só vê os próprios registros.
   **Nunca** use a *secret key* (`sb_secret_…`) nem a `service_role` no app.

5. (Opcional) Em **Authentication → Sign In / Providers → Email**, você pode desligar *Confirm email* para entrar logo após criar a conta.
   Se deixar ligado, confirme pelo link enviado ao e-mail antes do primeiro login.
6. Depois de publicar o site (passo 2), volte em **Authentication → URL Configuration** e coloque o endereço do site em **Site URL**
   (ex.: `https://seu-usuario.github.io/financas/`), para o link de confirmação de e-mail voltar para o app.

## 2. Publicar o site no GitHub Pages

1. Crie uma conta em **github.com** (se ainda não tiver) e um repositório novo, por exemplo `financas` (pode ser **Private** se tiver GitHub Pro; no plano grátis, Pages exige repositório **Public** — os dados não ficam no repositório, só o código do app).
2. Envie **o conteúdo da pasta `pwa`** para o repositório. O jeito mais simples: na página do repositório, *Add file → Upload files*, arraste todos os arquivos e pastas de dentro de `pwa` (index.html, sw.js, manifest.webmanifest, demo-data.json, pastas `js`, `css`, `icons`) e clique em *Commit changes*.
3. No repositório: **Settings → Pages** → *Source: Deploy from a branch* → branch `main`, pasta `/ (root)` → *Save*.
4. Em 1–2 minutos o endereço aparece no topo da página de Pages (ex.: `https://seu-usuario.github.io/financas/`).

> Alternativas equivalentes: Netlify ou Vercel (arraste a pasta `pwa` no painel deles) ou Cloudflare Pages.

## 3. Primeiro acesso

1. Abra o endereço do site, cole a **Project URL** e a **Publishable key** e clique em **Conectar**.
2. Clique em **Criar conta** (e-mail + senha). Depois, **Entrar**.
3. Escolha **Começar do zero** (cria as categorias sugeridas) ou **Carregar exemplo** para explorar com os dados fictícios.
4. Em **Ajustes**: defina a data de início do controle e cadastre contas (com saldo inicial), cartões e orçamentos.

Repita o passo 1 e o login no celular — os dados aparecem sincronizados.

## 4. Instalar como aplicativo

- **Computador (Chrome ou Edge):** clique no ícone de instalar na barra de endereço (⊕ / 🖥) ou menu ⋮ → *Instalar Finanças*. Abre em janela própria e aparece no menu Iniciar.
- **Android (Chrome):** menu ⋮ → *Instalar app* / *Adicionar à tela inicial*.
- **iPhone (Safari):** botão *Compartilhar* → *Adicionar à Tela de Início*.

## Atualizar o app depois

Envie os arquivos alterados para o repositório. Na próxima abertura o app baixa a versão nova
(o service worker busca a rede primeiro e usa o cache só quando está offline).

## Backup

Em **Ajustes → Conexão e backup**: *Exportar backup (JSON)* (para restaurar depois em *Importar backup*)
e *Exportar lançamentos (CSV)*, que abre direto no Excel. O Supabase gratuito também mantém o banco, mas exportar um backup de vez em quando é recomendável.
