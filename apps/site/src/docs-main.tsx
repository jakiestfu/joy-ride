import { createRoot } from 'react-dom/client';
import { DocsPage } from './docs/DocsPage';
import './styles.css';
import '@joy-ride/ui/documentation.css';
import './docs/docs.css';

createRoot(document.getElementById('root')!).render(<DocsPage />);
