import { createRoot } from 'react-dom/client';
import { LearnPage } from './LearnPage';

const root = createRoot(document.getElementById('root')!);
root.render(<LearnPage />);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
