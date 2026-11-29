import MarkdownIt from './vendor/markdown-it/markdown-it.esm.min.mjs';

const markdown = new MarkdownIt({html: false, linkify: true}).disable('image');
markdown.validateLink = url => /^https?:\/\//i.test(url);
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};

export function markdownBody(text) {
  const body = document.createElement('div');
  body.className = 'markdown';
  body.innerHTML = markdown.render(text);
  for (const table of body.querySelectorAll('table')) {
    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';
    table.replaceWith(scroll);
    scroll.append(table);
  }
  return body;
}
