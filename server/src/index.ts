import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import pickingsRouter from './routes/pickings.js'
import productsRouter from './routes/products.js'
import authRouter from './routes/auth.js'
import { requireAuth } from './requireAuth.js'

const app = express()
app.use(cors())
app.use(express.json())

// log rápido de cada petición, para no tener que reproducir los problemas a mano
app.use((req, res, next) => {
  const start = Date.now()
  res.on('finish', () => {
    console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`)
  })
  next()
})

app.use('/api/pickings', requireAuth, pickingsRouter)
app.use('/api/products', productsRouter)
app.use('/api/auth', authRouter)

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

const port = Number(process.env.PORT) || 3001
app.listen(port, () => {
  console.log(`Backend Almacen escuchando en http://localhost:${port}`)
})
