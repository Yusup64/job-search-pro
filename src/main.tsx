import { createRoot } from 'react-dom/client'
import { App } from './App'
import { inExtension } from './gateway'
import './styles.css'

document.documentElement.classList.add(inExtension ? 'extension' : 'preview')
createRoot(document.getElementById('root')!).render(<App />)
