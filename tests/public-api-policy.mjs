export const workspaceDependencies = {
  '@joy-ride/engine': [],
  '@joy-ride/browser': ['@joy-ride/engine'],
  '@joy-ride/ui': ['@joy-ride/engine', '@joy-ride/browser'],
  '@joy-ride/embed': ['@joy-ride/engine', '@joy-ride/browser', '@joy-ride/ui'],
};

export const approvedEntries = {
  engine: [
    '.',
    './engine',
    './simulation',
    './vehicles',
    './playground',
    './rendering',
    './physics',
    './audio',
    './input',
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
    './brand',
    './brand/logo',
    './code-block',
    './vehicle-hint',
    './styles.css',
  ],
  embed: ['.', './react', './bookmarklet'],
};
