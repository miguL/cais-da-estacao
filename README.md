# Cais da Estação

Site estático (HTML, CSS e JavaScript) dos quatro armazéns da Estrada da Estação, em Loulé. O modelo 3D ocupa o ecrã e muda com o scroll: planta em papel, maquete, modelo realista.

## Ver no computador

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

Não abre com duplo clique no `index.html`: o modelo precisa de um servidor, mesmo local.

## Publicar

GitHub Pages: Settings, Pages, branch `main`, pasta `/ (root)`. Basta fazer push; não há nada para compilar.

## Onde está cada coisa

| Ficheiro | O que tem |
|---|---|
| `index.html` | Textos, quadro de áreas, contactos |
| `css/style.css` | Cores e letra (as cores estão nas primeiras linhas) |
| `js/site.js` | O que cada capítulo mostra (`vistas` e `estados`, no início), modo Explorar, zoom das folhas |
| `js/visualizador.js` | Visualizador já compilado. Não editar aqui |
| `src/visualizador.js` | Código do visualizador. Depois de o mudar: `npm install` e `npm run build` |
| `modelo/` | Geometria, texturas, luz e folhas do modelo. Os ficheiros `_s` são os do telemóvel |
| `desenhos/` | Peças desenhadas em alta resolução; `m/` são as da página |
| `imagens/` | Fotografias, amostras de materiais, logótipos e imagem de partilha |

## Mudanças frequentes

- **Texto de um capítulo:** em `index.html`, procurar o título (por exemplo «Implantação»).
- **Ponto de vista de um capítulo:** em `js/site.js`, `vistas`: posição da câmara, ponto para onde olha, abertura. `alto` é a variante para telemóvel. Unidades em metros; norte é −z.
- **Endereço do site:** se deixar de ser `migul.github.io/cais-da-estacao`, mudar `og:url` e `og:image` no topo do `index.html`.
