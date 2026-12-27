import { createRoot } from 'react-dom/client'
import { registerStoreApp } from '../../shared/register.ts'
import { App } from './App.tsx'
import { Embed } from './ui/Embed.tsx'
import './styles.css'

// Another page may only ever frame the read-only view, so nobody can be
// tricked into clicking Share or Delete inside a disguised frame.
const embedded = window.top !== window || new URLSearchParams(location.search).get('embed') === '1'
if (!embedded) registerStoreApp()

createRoot(document.getElementById('root')!).render(embedded ? <Embed /> : <App />)
