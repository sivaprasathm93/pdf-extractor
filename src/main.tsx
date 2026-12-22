import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// #stats is another page, and only a reload switches to it when the address is edited.
window.addEventListener('hashchange', () => location.reload())

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <App />
    </StrictMode>,
)
