import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Register from './pages/Register'
import DashboardPreview from './pages/DashboardPreview'
import './App.css'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {import.meta.env.DEV && (
          <Route path="/preview" element={<DashboardPreview />} />
        )}
        <Route path="*" element={<Register />} />
      </Routes>
    </BrowserRouter>
  )
}
