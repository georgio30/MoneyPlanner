import { Navigate, useNavigate } from 'react-router-dom'

function Dashboard() {
  const navigate = useNavigate()
  const token = localStorage.getItem('token')
  const user = JSON.parse(localStorage.getItem('user') ?? 'null') as { name: string } | null

  if (!token) return <Navigate to="/login" replace />

  const logout = () => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    navigate('/login')
  }

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <div className="mx-auto max-w-2xl rounded-xl bg-white p-8 shadow space-y-4">
        <h1 className="text-2xl font-bold text-gray-800">
          Welcome{user ? `, ${user.name}` : ''}
        </h1>
        <button
          onClick={logout}
          className="rounded-lg bg-gray-200 px-4 py-2 font-semibold text-gray-700 hover:bg-gray-300"
        >
          Log out
        </button>
      </div>
    </div>
  )
}

export default Dashboard
