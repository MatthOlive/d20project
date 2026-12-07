# D20 Lab — Etapa 2: checklist e estado

## Arquitetura e preservação

- [x] `main` preservada; commit remoto usado como base: `711bfbfc9fa8975f890c577b07b2becdc9612751`.
- [x] Branch `develop/core-engine-v2` em worktree separado: `C:/Users/Matheus/.codex/worktrees/core-engine-v2/d20project`.
- [x] Branch `feat/t20-option-catalogs` e alterações locais ficaram intactas no checkout original; não foram incorporadas ao Lab.
- [x] Backup de 143 arquivos verificado: `C:/Users/Matheus/.codex/backups/d20project-feat-t20-option-catalogs-20261206.zip`; SHA-256 `DD85251CEB9ED9BDDCB2A9A988ABFEC97CEC84C4E883961E420B5F10A3A8B0E3`. Varredura não encontrou credenciais nos arquivos selecionados.
- [x] Supabase próprio de desenvolvimento: `d20-core-engine-dev`, ref `wdzliboreojurixwptjd`, região `sa-east-1`, criado sem custo adicional.
- [x] `.env.local` independente do worktree e ignorado pelo Git.
- [x] Cliente do Lab só aceita o projeto experimental ou Supabase local; bloqueia explicitamente produção `vgacodixwgwivxczqsnt` e outros projetos hospedados.
- [x] RLS habilitada nas 66 tabelas públicas do app; 149 políticas existentes; 39 tabelas incluídas na publicação Realtime; 1 bucket independente de Storage.
- [x] Identidade visual do Lab, etiqueta visível, ícones, manifesto e service worker próprios; manifesto/worker padrão originais preservados.
- [x] Site independente no projeto Vercel `d20-lab`: https://d20-lab.vercel.app. Projeto no plano Hobby, sem custo adicional observado; login de plataforma desativado só neste projeto para permitir acesso ao app, que continua exigindo login Supabase.
- [x] Vercel conectada ao repositório `MatthOlive/d20project`; branch de produção do projeto Lab: `develop/core-engine-v2`. A branch `main` da produção oficial não foi alterada.
- [x] Manifesto `/d20-lab-manifest.webmanifest`, worker `/d20-lab-sw.js` e ícones próprios retornam HTTP 200; o manifesto possui ID `/?app=d20-lab`, cache `d20-lab-shell-v1` e escopo na origem do Lab.
- [ ] Instalar e testar o PWA em navegador móvel/computador. No navegador interno, a página serviu o manifesto e mostrou as instruções de instalação, mas não abriu um instalador nativo.
- [!] O Supabase Free pode pausar o projeto após uma semana de pouca atividade; o serviço pode ser restaurado pelo proprietário. Disponibilidade contínua garantida exige plano pago, que não foi contratado.

## Banco e fixtures

- [x] Estrutura central do schema de produção reproduzida por migrations no projeto separado; nenhum usuário, ficha, campanha ou dado pessoal real foi copiado.
- [x] Catálogos-base públicos carregados: PokéRole (127 species, 597 moves, 162 abilities, 5.800 vínculos) e DigiRole (475 espécies, 756 técnicas).
- [x] Dois logins fictícios autenticam: GM `d20lab-gm@example.com` e player `d20lab-player@example.com`, cada um com papel correspondente nas quatro campanhas fictícias. Senhas rotacionadas após o primeiro commit e guardadas fora do Git em `C:/Users/Matheus/.codex/secrets/d20-lab-test-credentials.txt`.
- [x] Fixtures de PokéRole, DigiRole, Tormenta20 e Lancer, com cenas, fichas exemplo, tokens, mapa hexagonal e itens de catálogo fictícios.
- [x] Autenticação e leitura de jogos foram testadas via clientes autenticados; RLS permitiu acessar as campanhas às quais os usuários de teste foram associados.
- [ ] Fazer teste de escrita com permissões diferenciadas GM/jogador, edição persistente, rolagem multiplayer simultânea e sincronização Realtime completa.

## Exceções de migrations e conteúdo

- [x] Migrações centrais aplicadas no laboratório.
- [!] Uma migração que mexe em `realtime.messages` não pôde ser aplicada completamente porque o conector não é proprietário da tabela interna; partes públicas foram aplicadas sob nome de migration de laboratório.
- [!] Grant para o papel `sandbox_exec`, exclusivo de produção, foi omitido.
- [!] Seeds PokéRole e DigiRole foram importados como dados; no DigiRole foi necessário usar `ON CONFLICT DO NOTHING` porque a constraint da migration original não existe no schema posterior.
- [!] Duas atualizações de catálogo DigiRole grandes (3,6 MB e 4,2 MB) não foram carregadas pelo limite do conector.
- [ ] Revisar e normalizar o histórico remoto dessas exceções antes de depender de migrations incrementais na Etapa 3.

## Testes e preview

- [x] `npm ci` concluído.
- [x] Verificador de migrations (160 arquivos), checagem dos tipos Supabase (50 tabelas/37 funções), testes core, testes de integração, TypeScript e lint passaram; lint apresentou 16 warnings sem erros.
- [x] Build de produção client + SSR passou após as alterações de identidade do Lab.
- [!] O comando completo `npm run check` termina com falha apenas no `format:check`, que acusa 26 arquivos preexistentes não formatados no baseline. Os arquivos modificados para o isolamento foram verificados; não foi feita formatação em massa.
- [x] Preview local executado em `http://127.0.0.1:5174/auth`; conferidos login, dashboard, telas de mesa dos quatro sistemas e roster/ficha piloto Lancer. Nenhum erro de console nessas telas.
- [x] Endereço público do Lab testado: login do Supabase experimental, dashboard com quatro campanhas e sem erros de console. A URL pública mostrou o rótulo `D20 LAB · TESTE`.
- [x] Recursos PWA independentes conferidos via HTTP: manifesto, service worker e dois ícones responderam 200.
- [ ] Teste manual profundo das fichas/rolagens multiplayer e instalação PWA aguarda acesso ao app em um dispositivo/navegador móvel real.
- [x] `.env.local`, `supabase/config.toml` e a guarda do cliente foram conferidos contra a ref experimental. Nenhum acesso ou alteração foi feito no Supabase de produção nesta etapa.

## Fluxo de atualização daqui em diante

1. Desenvolver e testar no D20 Lab.
2. Verificar regressões, fluxos multiplayer e compatibilidade de sistemas.
3. Apresentar o resultado e aguardar aprovação explícita para publicar em produção.
4. Fazer backup e plano de reversão; integrar via Git e executar migrations controladas.
5. Conferir a produção depois da publicação e continuar o desenvolvimento no Lab.

Nenhuma publicação de produção está autorizada ou foi realizada nesta etapa.

## Core Engine v0.2 — requisitos prioritários, ainda não iniciados

- [ ] Remover RPC `commit_game_engine_state` como fonte de estado calculado no cliente; transições e rolagens devem ser autoritativas no servidor.
- [ ] Idempotência transacional, eventos duráveis entre sessões e recuperação de ações interrompidas.
- [ ] Validar RLS, permissões, concorrência e sincronização multiplayer.
- [ ] Separar regras RPG do núcleo compartilhado e versionar regras por sistema/edição.
- [ ] Preservar PokéRole/DigiRole; manter o motor Lancer isolado até provar compatibilidade; avaliar componentes T20 existentes antes de reaproveitá-los.

**A implementação estrutural do motor ainda não começou.** A Etapa 3 aguarda a autenticação da hospedagem, revisão do endereço permanente e validações manuais pendentes.
