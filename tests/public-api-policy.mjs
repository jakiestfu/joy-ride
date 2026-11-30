export const workspaceDependencies = {
  '@joy-ride/game': [],
  '@joy-ride/browser': ['@joy-ride/game'],
  '@joy-ride/ui': ['@joy-ride/game', '@joy-ride/browser'],
  '@joy-ride/embed': ['@joy-ride/game', '@joy-ride/browser', '@joy-ride/ui'],
};

export const approvedEntries = {
  game: [
    '.',
    './engine',
    './simulation',
    './vehicles',
    './playground',
    './rendering',
    './physics',
    './audio',
    './input',
    './intro',
    './tutorial',
    './debris',
  ],
  browser: ['.', './lifecycle'],
  ui: [
    '.',
    './controls',
    './documentation',
    './documentation.css',
    './embed-core',
    './theme',
    './theme.css',
    './vehicle-popover',
  ],
  embed: ['.', './bookmarklet'],
};
