import '@fontsource/playfair-display/600.css'
import '@fontsource/playfair-display/700.css'
import '../../shared/tokens.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerStoreApp } from '../../shared/register.ts'
import { App } from './App.tsx'

registerStoreApp()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
