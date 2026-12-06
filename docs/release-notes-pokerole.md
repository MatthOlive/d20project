# D20 Project v0.2.72 — notas de atualização: PokéRole 2.0

Esta versão corrige a identificação do instalador e substitui a publicação v0.2.71, cujo pacote continuava marcado internamente como v0.2.70.

## Mudanças

- **HP e Will extras:** o valor atual agora pode ultrapassar o máximo. O excedente fica implícito e é indicado na ficha e no token. Exemplo: `10/7` significa 7 pontos normais e 3 extras.
- **Adicionar Pokémon ao combate em andamento:** o mestre escolhe numa lista quais personagens fora do encontro devem entrar. Os outros não são adicionados.
- **Iniciativa conforme o controlador:** Pokémon de jogadores ficam aguardando a rolagem do jogador. Se o mestre for o único controlador da ficha, o motor rola automaticamente.
- **Reorganizar turnos:** o mestre pode arrastar personagens na lista para mudar sua posição. A ordem nova sincroniza com os jogadores e o turno que estava ativo continua ativo.
- **Crítico:** um crítico confirmado adiciona dois dados ao dano.
- **Reações:** os dados rolados aparecem no cartão do resultado para todos acompanharem.
- **Condições no mapa:** ícones de status dos Pokémon ficam visíveis para os jogadores.
- **Menor atraso nas ações do mapa:** atualizações de movimento e de estado dos tokens aparecem mais rápido; a criação de token também atualiza o mapa imediatamente enquanto o servidor confirma a gravação.

## Como usar

1. **Dar HP ou Will extra:** edite o valor atual e digite um total acima do máximo. Por exemplo, informe `10` se o máximo for `7`. O sistema mostra `10/7` e `+3 extra`.
2. **Adicionar Pokémon durante o combate:** no motor de encontro, clique em **Selecionar personagens para adicionar**, marque os Pokémon desejados e confirme.
3. **Rolar iniciativa:** cada jogador rola pelo próprio Pokémon na ficha ou no painel do motor. O mestre pode rolar automaticamente para fichas sem jogadores vinculados além dele.
4. **Mudar a ordem dos turnos:** durante o combate, arraste uma linha da lista de turnos até a posição desejada. Só o mestre pode reorganizar.
5. **Ver críticos, reações e status:** role moves e reações normalmente; os dados aparecem nos cartões do chat. Os status aparecem como ícones sobre o token no mapa.

As migrações necessárias foram aplicadas ao Supabase e verificadas. Estas notas acompanham a versão de PokéRole publicada pelo atualizador do aplicativo.
