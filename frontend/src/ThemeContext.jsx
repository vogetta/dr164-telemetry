import { createContext, useContext, useState, useEffect } from 'react'

const ThemeContext = createContext({ darkMode: false, toggleDark: () => {} })

export function ThemeProvider({ children }) {
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('telemetria_dark_mode') === 'true' } catch { return false }
  })

  useEffect(() => {
    localStorage.setItem('telemetria_dark_mode', darkMode)
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const toggleDark = () => setDarkMode(v => !v)

  return (
    <ThemeContext.Provider value={{ darkMode, toggleDark }}>
      {children}
    </ThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
