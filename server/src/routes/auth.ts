import { Router } from 'express'
import { clearFailures, getLockout, registerFailure, setPin, verifyMasterPin, verifyPin } from '../pinStore.js'
import { createSession, destroySession } from '../sessionStore.js'

const router = Router()

const ACCOUNT = { id: 11, nombre: 'Almacén' }

router.post('/login', (req, res) => {
  const { pin } = req.body ?? {}
  if (typeof pin !== 'string') {
    res.status(400).json({ error: 'Solicitud inválida' })
    return
  }

  const lockKey = 'login'
  const lockoutMs = getLockout(lockKey)
  if (lockoutMs > 0) {
    res.status(429).json({ error: 'Demasiados intentos. Espera un momento.', retryAfterMs: lockoutMs })
    return
  }

  if (!verifyPin(pin)) {
    registerFailure(lockKey)
    res.status(401).json({ error: 'PIN incorrecto' })
    return
  }

  clearFailures(lockKey)
  const token = createSession(ACCOUNT.id, ACCOUNT.nombre)
  res.json({ id: ACCOUNT.id, nombre: ACCOUNT.nombre, token })
})

router.post('/logout', (req, res) => {
  const { token } = req.body ?? {}
  if (typeof token === 'string') destroySession(token)
  res.json({ ok: true })
})

router.post('/verify-master', (req, res) => {
  const { masterPin } = req.body ?? {}
  if (typeof masterPin !== 'string') {
    res.status(400).json({ error: 'Solicitud inválida' })
    return
  }

  const lockKey = 'reset-pin'
  const lockoutMs = getLockout(lockKey)
  if (lockoutMs > 0) {
    res.status(429).json({ error: 'Demasiados intentos. Espera un momento.', retryAfterMs: lockoutMs })
    return
  }

  if (!verifyMasterPin(masterPin)) {
    registerFailure(lockKey)
    res.status(401).json({ error: 'PIN maestro incorrecto' })
    return
  }

  res.json({ ok: true })
})

router.post('/reset-pin', (req, res) => {
  const { masterPin, newPin } = req.body ?? {}
  if (typeof masterPin !== 'string' || typeof newPin !== 'string') {
    res.status(400).json({ error: 'Solicitud inválida' })
    return
  }
  if (!/^\d{4}$/.test(newPin)) {
    res.status(400).json({ error: 'El PIN nuevo debe tener 4 dígitos' })
    return
  }

  const lockKey = 'reset-pin'
  const lockoutMs = getLockout(lockKey)
  if (lockoutMs > 0) {
    res.status(429).json({ error: 'Demasiados intentos. Espera un momento.', retryAfterMs: lockoutMs })
    return
  }

  if (!verifyMasterPin(masterPin)) {
    registerFailure(lockKey)
    res.status(401).json({ error: 'PIN maestro incorrecto' })
    return
  }

  clearFailures(lockKey)
  setPin(newPin)
  res.json({ ok: true })
})

export default router
