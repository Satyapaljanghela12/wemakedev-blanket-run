import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// The hosted build accepts only the four public outputs from this SAM template.
function checkStackSettings(env: Record<string, string>) {
  const region = /^https:\/\/[a-z0-9]+\.execute-api\.([a-z0-9-]+)\.amazonaws\.com$/.exec(
    env.VITE_API_URL ?? '',
  )?.[1]
  const issuer = /^https:\/\/cognito-idp\.([a-z0-9-]+)\.amazonaws\.com\/([a-z0-9-]+)_[A-Za-z0-9]+$/.exec(
    env.VITE_ISSUER ?? '',
  )
  const login = /^https:\/\/[a-z0-9-]+\.auth\.([a-z0-9-]+)\.amazoncognito\.com$/.exec(
    env.VITE_LOGIN_ORIGIN ?? '',
  )
  const errors = []
  if (!region || region === 'region') errors.push('VITE_API_URL')
  if (!issuer || issuer[1] !== region || issuer[2] !== region) errors.push('VITE_ISSUER')
  if (!login || login[1] !== region) errors.push('VITE_LOGIN_ORIGIN')
  if (!/^[a-zA-Z0-9_]+$/.test(env.VITE_CLIENT_ID ?? '')) errors.push('VITE_CLIENT_ID')
  if (errors.length) {
    throw Error('Copy the matching SAM stack outputs into these build settings — ' + errors.join(', '))
  }
}

export default defineConfig(({ mode }) => {
  if (mode === 'deployment') checkStackSettings(loadEnv(mode, '.', 'VITE_'))
  return {
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      proxy: { '/api': 'http://127.0.0.1:8012' },
    },
  }
})
