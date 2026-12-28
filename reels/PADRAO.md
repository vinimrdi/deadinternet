# Padrão fixo dos Reels (Dead Internet Theory)

Todo Reel gerado pelo robô segue estas regras. Elas estão no código do gerador (gerador/v4/reel4.html), então nenhum vídeo sai diferente.

## 1. Zona segura (Instagram e TikTok)
- Texto e números que precisam ser lidos ficam só entre x 84 e 936 e entre y 270 e 1600 (tela 1080x1920).
- Coluna de ícones (curtir, comentar, repostar, enviar, salvar): abaixo de y 1250, nenhum texto passa de x 860. Medido num print real do Reels no iPhone: o Instagram amplia o vídeo e corta as laterais, então os ícones começam em x ~926 do vídeo, não em 980 como dizem os guias.
- Rodapé: legenda e nome da conta ocupam os últimos ~310-320 px (guias 2026 para Reels e TikTok). Nada legível abaixo de y 1600.
- Texto longo perto dos ícones quebra em 2 linhas equilibradas, em vez de diminuir a fonte.
- A grade do perfil do Instagram corta a capa em 3:4, de y 240 a 1680. Todo o conteúdo da capa precisa caber nesse recorte.
- Embaixo (legenda, nome da conta) e na direita (botões de curtir/comentar) o app cobre a tela. Ali só fundo.
- Motivo (Lei de Jakob): o público já conhece onde o app põe os botões; conteúdo ali some.

## 2. Hierarquia: 1 foco por cena
- Cada cena tem um único foco: o número grande em laranja (ou a frase-chave).
- Laranja (#ff5a1f) é a única cor de destaque. Serve para número principal, plataforma da prova e pontos de IA (efeito Von Restorff).
- Ordem de leitura fixa, de cima para baixo: AO VIVO, título, card, plataformas, rede, prova.

## 3. Escala de tipo (px no canvas 1080)
- Título 80 · número 200 · texto do card 44 · nomes na rede 28 · rótulos 24 · letra miúda 22.
- Nada menor que 22 px, porque no celular isso vira cerca de 8 pt.
- Espaçamento em múltiplos de 8.

## 4. Carga cognitiva e tempo de leitura
- No máximo 14 palavras por card.
- Cada card fica na tela pelo menos 1 s + 0,3 s por palavra.
- Linhas balanceadas: sem palavra sozinha na última linha.
- Plataformas na ordem do site: Instagram, YouTube, TikTok, X, LinkedIn, Spotify. Wikipédia e Bluesky não aparecem.

## 5. Alinhamento óptico
- Borda esquerda pela tinta da letra, não pela caixa, em todos os textos serifados e nos números grandes.
- Símbolo da unidade: % com 44% do tamanho do número, na linha de base. × centrado na altura da maiúscula. Distância de 5% do tamanho do número.
- Texto mono com espaçamento: centro corrigido, sem o espaço que sobra no fim.
- Ponto do AO VIVO centrado na altura das maiúsculas de LIVE.
- Valores das plataformas no mesmo tamanho. Se não couber, a fonte diminui até 30 px, nunca muda de linha.
- Rótulos da rede não se sobrepõem. Se bater, o rótulo vai para baixo do grupo. Se ainda bater, mostra só o nome.

## 6. Contraste
- Texto secundário com pelo menos 4,5:1 sobre o fundo.
- Rótulos de fundo da rede com opacidade de pelo menos 60%.

## 7. Honestidade
- Todo número tem fonte e data na tela.
- Medição nossa sai com a data real (ex.: Dec 28), na tela e na legenda. Nunca "today", "yesterday" ou "this week": o vídeo é publicado dias depois de gerado.
- Nunca mostrar CLOSED, zero ou vazio. Plataforma sem número com fonte e data fica fora da fileira. Nunca inventamos número.
- Os números são os mesmos da tela principal do site.
- Os pontos seguem a fatia medida de cada rede, e a tela avisa que não são posts individuais.

## 8. Capa
- O primeiro frame é uma capa completa: título, número, plataformas, rede com nomes e prova.
- A capa é conferida com o recorte 3:4 da grade do Instagram antes de sair.

## 9. Reels acompanham o site
- Sempre que o site ganhar dado novo, plataforma nova ou função nova que faça sentido em vídeo, o gerador dos Reels é atualizado junto, seguindo este padrão.

## 10. Trilha
- Todo Reel sai com a faixa própria "Dead Signal" (`reels/audio/dead-signal.flac`), sempre a partir do segundo 0, para todos carregarem a mesma gravação. O gerador soma um baque curto em cada troca de cena.
- A faixa é composição própria, sintetizada do zero por `scripts/reels-track.py`, sem amostras de terceiros. 120 BPM, 4/4, sem melodia. Todo corte de cena cai em meio segundo, ou seja, sempre em cima da batida. Cena nova segue essa regra.
- Nunca trocar por música da biblioteca do Instagram ou do TikTok na hora de postar: o áudio próprio já está no arquivo.
- Não regravar a faixa sem motivo: mudar o arquivo quebra a identidade do áudio do perfil.
