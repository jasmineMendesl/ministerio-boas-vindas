# Ministério de Boas-Vindas

Aplicação mobile-first do Ministério de Boas-Vindas. Voluntários autenticados registram visitantes pelo botão **Cadastrar Visitante** no Dashboard ou na área **Visitantes**. Projeto Pertencer é o café com visitantes realizado pelo ministério.

## Executar localmente

1. Instale Node.js 20 ou superior e execute `npm install`.
2. Copie `.env.example` para `.env.local` e configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`. A variável legada `VITE_SUPABASE_ANON_KEY` também é aceita.
3. Execute `npm run dev`.

`.env.local` está ignorado pelo Git. Publishable Keys são próprias para o cliente com RLS habilitado. Não use secret/service-role keys em variáveis `VITE_*`, no frontend ou no GitHub.

## GitHub Pages

O workflow `.github/workflows/pages.yml` constrói e publica o site em pushes para `main` ou `master`. No GitHub:

1. Em **Settings → Pages**, escolha **GitHub Actions** como fonte de publicação.
2. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`. A Publishable Key será incorporada ao JavaScript público do site; nunca cadastre uma Secret Key ou `service_role` nessas variáveis.
3. Faça push para `main` ou `master` e acompanhe a execução em **Actions**.

O workflow define automaticamente o caminho-base do repositório. No GitHub Pages, as rotas usam hash para funcionar sem configuração de servidor.

## Supabase

A migration `202611050001_initial_schema.sql` cria as tabelas e políticas de acesso com RLS. A migration `202612010002_disable_public_visitor_registration.sql` desativa o cadastro público no banco e preserva os registros históricos.

O runtime das Edge Functions recebe a chave administrativa no backend. Ela não deve ser copiada para `.env.local`, GitHub Actions ou código do navegador.

## Banco e verificações

Para aplicar migrations futuras, vincule a CLI ao projeto e rode `npm run db:push`. A migration inicial verifica colisões de nomes e aborta se as tabelas já existirem.

```sh
npm test
npm run test:db
npm run build
```

## Escalas

A área autenticada `/escala` permite que admin cadastre uma escala por data e culto (domingo às 10h, domingo às 18h ou quinta às 19h15), atribua voluntários em sete funções usando os nomes salvos no banco. Team tem acesso somente de leitura. A próxima atribuição pessoal aparece em destaque no Dashboard. A migration `202611060002_ministry_schedules_and_auth_profiles.sql` precisa ser aplicada no Supabase para ativar o módulo.

### Notificações em segundo plano

O sistema usa Web Push e segue os limites do plano Supabase. A migration `202611060003_background_web_push.sql` e as chaves VAPID são necessárias para a ativação. A chave pública fica em `src/lib/push-config.ts` e a chave privada fica nos secrets do Supabase. Avisos da escala seguem para os voluntários atribuídos quando o admin publica a escala.
