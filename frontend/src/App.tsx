
import { useEffect, useRef, useState } from 'react'
import {
  Activity, AudioLines, Bell, ChevronRight,
  Clock3, FileAudio, FileCheck2, FolderOpen, Gauge,
  LayoutDashboard, LockKeyhole, Menu, Network, Phone, Radio,
  RefreshCw, Settings, Shield, ShieldAlert, ShieldCheck,
  Sparkles, UploadCloud, X, Zap
} from 'lucide-react'
import './App.css'
import LocalVoiceCall from './VoiceCall'

const API = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8001').replace(/\/$/, '')

type Page =
  | 'Overview'
  | 'Analyze Audio'
  | 'Live Workflow'
  | 'System Health'
  | 'Call Vault'
  | 'Voice Call'
  | 'Threat Intelligence'
  | 'AI Services'
  | 'Event Logs'
  | 'Settings'

type Health = {
  status: string
  application?: string
  message?: string
}

type Indicator = {
  category: string
  evidence: string
  explanation: string
  severity: string
}

type Report = {
  status: string
  threat_level: string
  summary: string
  indicators: Indicator[]
  recommendations: string[]
  disclaimer: string
  model: string
}

type Transcript = {
  transcript: string
  detected_language?: string | null
  duration_seconds?: number | null
  model: string
}

type MonitorEvent = {
  id: number
  time: string
  message: string
  type: 'info' | 'success' | 'warning' | 'error'
}

const navigation: { name: Page; icon: typeof LayoutDashboard; group: string }[] = [
  { name: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' },
  { name: 'Analyze Audio', icon: AudioLines, group: 'WORKSPACE' },
  { name: 'Call Vault', icon: FolderOpen, group: 'WORKSPACE' },
  { name: 'Voice Call', icon: Phone, group: 'WORKSPACE' },
  { name: 'Threat Intelligence', icon: ShieldAlert, group: 'INTELLIGENCE' },
  { name: 'AI Services', icon: Sparkles, group: 'INTELLIGENCE' },
  { name: 'Live Workflow', icon: Network, group: 'OPERATIONS' },
  { name: 'System Health', icon: Activity, group: 'OPERATIONS' },
  { name: 'Event Logs', icon: Clock3, group: 'OPERATIONS' },
  { name: 'Settings', icon: Settings, group: 'SYSTEM' },
]

async function apiError(response: Response) {
  try {
    const body = await response.json()
    return body.detail || body.message || `Request failed (${response.status})`
  } catch {
    return `Request failed (${response.status})`
  }
}

function App() {
  const [page, setPage] = useState<Page>('Overview')
  const [health, setHealth] = useState<Health | null>(null)
  const [healthLoading, setHealthLoading] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [language, setLanguage] = useState('auto')
  const [mobileMenu, setMobileMenu] = useState(false)
  const [monitorEvents, setMonitorEvents] = useState<MonitorEvent[]>([])
  const [lastActivity, setLastActivity] = useState<number | null>(null)

  const fileInput = useRef<HTMLInputElement>(null)

  function logEvent(
    message: string,
    type: MonitorEvent['type'] = 'info'
  ) {
    const event: MonitorEvent = {
      id: Date.now() + Math.random(),
      time: new Date().toLocaleTimeString(),
      message,
      type,
    }

    setMonitorEvents(previous => [event, ...previous].slice(0, 30))
    setLastActivity(Date.now())
  }

  async function checkHealth() {
    setHealthLoading(true)

    try {
      const response = await fetch(`${API}/api/v1/health`, {
        signal: AbortSignal.timeout(8000),
      })

      if (!response.ok) {
        throw new Error('Backend health check failed')
      }

      setHealth(await response.json())
    } catch {
      setHealth(null)
    } finally {
      setHealthLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void checkHealth()

    const timer = window.setInterval(() => {
      void checkHealth()
    }, 30000)

    return () => window.clearInterval(timer)
  }, [])

  function selectFile(selected: File | undefined) {
    setError('')
    setReport(null)
    setTranscript(null)

    if (!selected) return

    const allowed = ['.wav', '.flac', '.ogg']
    const extension = selected.name
      .slice(selected.name.lastIndexOf('.'))
      .toLowerCase()

    if (!allowed.includes(extension)) {
      setFile(null)
      setError('Unsupported format. Please choose a WAV, FLAC or OGG file.')
      return
    }

    setFile(selected)
  }

  async function analyseAudio() {
    if (!file || busy) return

    setBusy(true)
    setStage('Starting analysis')
    logEvent('Audio analysis started', 'info')

    setError('')
    setReport(null)
    setTranscript(null)

    try {
      // STEP 1: Audio validation

      const uploadData = new FormData()
      uploadData.append('file', file)

      setStage('Validating audio file')
      logEvent('Audio validation started', 'info')

      const validation = await fetch(`${API}/api/v1/audio/upload`, {
        method: 'POST',
        body: uploadData,
        signal: AbortSignal.timeout(60000),
      })

      if (!validation.ok) {
        throw new Error(await apiError(validation))
      }

      logEvent('Audio validation completed', 'success')

      // STEP 2: Speech transcription

      const transcriptionData = new FormData()
      transcriptionData.append('file', file)

      if (language !== 'auto') {
        transcriptionData.append('language', language)
      }

      setStage('Transcribing audio')
      logEvent('Speech transcription started', 'info')

      const transcriptionResponse = await fetch(
        `${API}/api/v1/audio/transcribe`,
        {
          method: 'POST',
          body: transcriptionData,
          signal: AbortSignal.timeout(180000),
        }
      )

      if (!transcriptionResponse.ok) {
        throw new Error(await apiError(transcriptionResponse))
      }

      const transcriptResult: Transcript =
        await transcriptionResponse.json()

      if (!transcriptResult.transcript?.trim()) {
        throw new Error(
          'The transcription service returned an empty transcript.'
        )
      }

      setTranscript(transcriptResult)
      logEvent('Speech transcription completed', 'success')

      // STEP 3: Threat intelligence

      setStage('Analysing conversational threats')
      logEvent('Threat intelligence analysis started', 'info')

      const threatResponse = await fetch(
        `${API}/api/v1/threat-intelligence/analyze`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            transcript: transcriptResult.transcript,
          }),
          signal: AbortSignal.timeout(180000),
        }
      )

      if (!threatResponse.ok) {
        throw new Error(await apiError(threatResponse))
      }

      const threatResult: Report = await threatResponse.json()

      setReport(threatResult)
      logEvent('Threat intelligence analysis completed', 'success')

      setStage('Analysis completed')
      logEvent('Audio analysis completed successfully', 'success')
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred.'

      setError(message)
      setStage('Analysis failed')
      logEvent(message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const isHealthy = health?.status === 'healthy'

  return (
    <div className="min-h-screen text-[#e8eaf2]">
      <div className="flex min-h-screen">

        {mobileMenu && (
          <button
            className="fixed inset-0 z-30 bg-black/60 md:hidden"
            onClick={() => setMobileMenu(false)}
            aria-label="Close navigation"
          />
        )}

        {/* SIDEBAR */}

        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-[250px] flex-col border-r border-white/[0.07] bg-[#0e101b] px-4 py-5 transition-transform md:static md:translate-x-0 ${mobileMenu ? 'translate-x-0' : '-translate-x-full'
            }`}
        >
          <div className="mb-9 flex items-center justify-between px-2">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 shadow-lg shadow-violet-900/30">
                <Shield size={22} />
              </div>

              <div>
                <div className="text-[17px] font-bold tracking-tight">
                  VaniShield<span className="text-violet-400"> AI</span>
                </div>
                <div className="text-[10px] tracking-[.19em] text-slate-500">
                  VOICE SECURITY PLATFORM
                </div>
              </div>
            </div>

            <button
              className="text-slate-500 md:hidden"
              onClick={() => setMobileMenu(false)}
            >
              <X size={19} />
            </button>
          </div>

          <div className="mb-3 px-3 text-[10px] font-semibold tracking-[.18em] text-slate-600">
            PLATFORM
          </div>

          <nav className="flex-1 space-y-6 overflow-y-auto">
            {['WORKSPACE', 'INTELLIGENCE', 'OPERATIONS', 'SYSTEM'].map(group => (
              <div key={group}>
                <div className="mb-2 px-3 text-[10px] font-semibold tracking-[.16em] text-slate-600">
                  {group}
                </div>

                <div className="space-y-1">
                  {navigation
                    .filter(item => item.group === group)
                    .map(item => {
                      const Icon = item.icon

                      return (
                        <button
                          key={item.name}
                          onClick={() => {
                            setPage(item.name)
                            setMobileMenu(false)
                          }}
                          className={`sidebar-link ${page === item.name ? 'active' : ''
                            }`}
                        >
                          <Icon size={17} />
                          <span>{item.name}</span>

                          {page === item.name && (
                            <ChevronRight
                              size={14}
                              className="ml-auto"
                            />
                          )}
                        </button>
                      )
                    })}
                </div>
              </div>
            ))}
          </nav>

          <div className="panel-soft mt-5 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-300">
              <LockKeyhole size={14} className="text-violet-400" />
              Privacy first
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500">
              Audio analysis provides risk indicators, not definitive proof
              of fraud or synthetic speech.
            </p>
          </div>

          <div className="mt-4 flex items-center justify-between px-2 text-[10px] text-slate-600">
            <span>VaniShield AI</span>
            <span>v1.0.0</span>
          </div>
        </aside>

        {/* MAIN CONTENT */}

        <main className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 flex h-[70px] items-center justify-between border-b border-white/[0.07] bg-[#0b0d17]/90 px-5 backdrop-blur-xl md:px-8">
            <div className="flex items-center gap-3">
              <button
                className="text-slate-400 md:hidden"
                onClick={() => setMobileMenu(true)}
              >
                <Menu size={21} />
              </button>

              <div>
                <div className="text-sm font-semibold">{page}</div>
                <div className="hidden text-[11px] text-slate-500 sm:block">
                  VaniShield AI / {page}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-2 rounded-full border border-white/[0.07] bg-white/[0.025] px-3 py-2 sm:flex">
                <span
                  className={`h-2 w-2 rounded-full ${isHealthy ? 'bg-emerald-400' : 'bg-red-400'
                    }`}
                />

                <span className="text-[11px] text-slate-400">
                  {healthLoading
                    ? 'Checking backend'
                    : isHealthy
                      ? 'Backend online'
                      : 'Backend unavailable'}
                </span>
              </div>

              <button
                onClick={() => void checkHealth()}
                className="rounded-lg border border-white/[0.08] p-2 text-slate-400 hover:bg-white/5"
                title="Refresh health"
              >
                <RefreshCw size={16} />
              </button>

              <button className="relative rounded-lg border border-white/[0.08] p-2 text-slate-400">
                <Bell size={16} />
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-violet-400" />
              </button>

              <div className="flex h-8 w-8 items-center justify-center rounded-full border border-violet-400/30 bg-violet-500/15 text-xs font-bold text-violet-300">
                VS
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1500px] p-5 md:p-8">

            {page === 'Overview' && (
              <Overview
                health={health}
                loading={healthLoading}
                onNavigate={setPage}
              />
            )}

            {page === 'Analyze Audio' && (
              <section className="space-y-6">
                <PageHeading
                  eyebrow="AUDIO INTELLIGENCE"
                  title="Analyse a voice recording"
                  subtitle="Inspect audio, transcribe speech and identify conversational threat indicators."
                />

                <div className="grid gap-5 xl:grid-cols-[1.1fr_.9fr]">

                  {/* AUDIO UPLOAD */}

                  <div className="panel p-5 md:p-7">
                    <div className="mb-5 flex items-center gap-3">
                      <div className="rounded-xl bg-violet-500/15 p-3 text-violet-300">
                        <UploadCloud size={22} />
                      </div>

                      <div>
                        <h3 className="font-semibold">Upload audio</h3>
                        <p className="text-xs text-slate-500">
                          Supported formats: WAV, FLAC, OGG
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => fileInput.current?.click()}
                      className="flex min-h-[190px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-violet-400/30 bg-violet-500/[0.035] p-5 text-center transition hover:border-violet-400/60 hover:bg-violet-500/[0.07]"
                    >
                      <FileAudio size={35} className="mb-3 text-violet-300" />

                      <span className="text-sm font-semibold">
                        {file ? file.name : 'Choose an audio recording'}
                      </span>

                      <span className="mt-2 text-xs text-slate-500">
                        {file
                          ? `${(file.size / 1024 / 1024).toFixed(2)} MB`
                          : 'Browse files from your device'}
                      </span>

                      <span className="mt-4 rounded-lg border border-white/10 px-4 py-2 text-xs text-slate-300">
                        Browse files
                      </span>
                    </button>

                    <input
                      ref={fileInput}
                      type="file"
                      accept=".wav,.flac,.ogg,audio/wav,audio/flac,audio/ogg"
                      className="hidden"
                      onChange={e => selectFile(e.target.files?.[0])}
                    />

                    {file && (
                      <div className="mt-3 flex items-center justify-between rounded-lg bg-white/[0.035] p-3 text-xs">
                        <span className="truncate text-slate-300">
                          {file.name}
                        </span>

                        <button
                          onClick={() => {
                            setFile(null)
                            setReport(null)
                            setTranscript(null)
                            setError('')
                            if (fileInput.current) {
                              fileInput.current.value = ''
                            }
                          }}
                          className="ml-3 text-slate-500 hover:text-red-400"
                          aria-label="Remove selected file"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}

                    <div className="mt-5">
                      <label className="mb-2 block text-xs font-medium text-slate-400">
                        Transcription language
                      </label>

                      <select
                        value={language}
                        onChange={e => setLanguage(e.target.value)}
                        className="w-full rounded-lg border border-white/10 bg-[#151727] px-3 py-3 text-sm text-slate-200 outline-none focus:border-violet-400"
                      >
                        <option value="auto">Automatic detection</option>
                        <option value="en">English</option>
                        <option value="hi">Hindi</option>
                      </select>
                    </div>

                    <button
                      disabled={!file || busy}
                      onClick={() => void analyseAudio()}
                      className="action-button primary-button mt-5 w-full py-3"
                    >
                      {busy ? (
                        <>
                          <RefreshCw size={16} className="animate-spin" />
                          {stage || 'Processing...'}
                        </>
                      ) : (
                        <>
                          <Sparkles size={16} />
                          Start analysis
                        </>
                      )}
                    </button>

                    {error && (
                      <div className="mt-4 rounded-lg border border-red-500/20 bg-red-500/[0.07] p-3 text-xs leading-relaxed text-red-300">
                        {error}
                      </div>
                    )}

                    <p className="mt-4 text-[11px] leading-relaxed text-slate-600">
                      Only analyse recordings you are authorised to use.
                      Browser recording and direct mobile-call capture are
                      not connected in this version.
                    </p>
                  </div>

                  {/* ANALYSIS REPORT */}

                  <div className="panel min-h-[300px] p-5 md:p-7">
                    <div className="mb-5 flex items-center gap-3">
                      <div className="rounded-xl bg-cyan-500/10 p-3 text-cyan-300">
                        <ShieldCheck size={21} />
                      </div>

                      <div>
                        <h3 className="font-semibold">Analysis report</h3>
                        <p className="text-xs text-slate-500">
                          Results returned by your backend
                        </p>
                      </div>
                    </div>

                    {!report && !transcript && !busy && (
                      <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
                        <div className="mb-4 rounded-full border border-white/10 bg-white/[0.025] p-5">
                          <FileCheck2 size={28} className="text-slate-600" />
                        </div>

                        <p className="text-sm text-slate-400">
                          Your report will appear here
                        </p>

                        <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-600">
                          Upload an audio file to begin transcription and
                          conversational threat analysis.
                        </p>
                      </div>
                    )}

                    {busy && (
                      <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
                        <RefreshCw
                          size={28}
                          className="mb-4 animate-spin text-violet-400"
                        />
                        <p className="text-sm font-medium">{stage}</p>
                        <p className="mt-2 text-xs text-slate-500">
                          Waiting for the backend response...
                        </p>
                      </div>
                    )}

                    {transcript && (
                      <div className="mb-5 rounded-xl bg-white/[0.035] p-4">
                        <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                          <span className="text-slate-300">Transcript</span>
                          <span className="text-slate-500">
                            {transcript.detected_language || 'Language not reported'}
                          </span>
                        </div>

                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-400">
                          {transcript.transcript}
                        </p>
                      </div>
                    )}

                    {report && <ReportView report={report} />}
                  </div>
                </div>
              </section>
            )}

            {page !== 'Overview' && page !== 'Analyze Audio' && (
              <OtherPage
                page={page}
                health={health}
                loading={healthLoading}
                busy={busy}
                stage={stage}
                events={monitorEvents}
                lastActivity={lastActivity}
                onRefresh={() => void checkHealth()}
              />
            )}
          </div>

          <footer className="border-t border-white/[0.06] px-6 py-5 text-center text-[10px] text-slate-600">
            VaniShield AI · Responsible voice security intelligence · Risk
            indicators are not proof of fraud
          </footer>
        </main>
      </div>
    </div>
  )
}

function PageHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string
  title: string
  subtitle: string
}) {
  return (
    <div>
      <div className="mb-2 text-[10px] font-bold tracking-[.2em] text-violet-400">
        {eyebrow}
      </div>

      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
        {title}
      </h1>

      <p className="mt-2 text-sm text-slate-500">{subtitle}</p>
    </div>
  )
}

function Overview({
  health,
  loading,
  onNavigate,
}: {
  health: Health | null
  loading: boolean
  onNavigate: (page: Page) => void
}) {
  const healthy = health?.status === 'healthy'

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeading
          eyebrow="SECURITY OPERATIONS / OVERVIEW"
          title="Welcome to VaniShield"
          subtitle="Your voice security intelligence workspace."
        />

        <button
          onClick={() => onNavigate('Analyze Audio')}
          className="action-button primary-button"
        >
          <Zap size={16} />
          New analysis
        </button>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-violet-400/20 bg-gradient-to-br from-[#211a43] via-[#17172e] to-[#101522] p-6 md:p-8">
        <div className="pointer-events-none absolute -right-10 -top-24 h-72 w-72 rounded-full bg-violet-500/10 blur-3xl" />

        <div className="relative max-w-2xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-violet-300/20 bg-violet-300/10 px-3 py-1.5 text-[10px] font-semibold tracking-wider text-violet-200">
            <Sparkles size={12} />
            AI-POWERED VOICE SECURITY
          </div>

          <h2 className="text-2xl font-bold leading-tight md:text-4xl">
            Hear Beyond the Voice.
            <br />
            <span className="text-violet-300">
              Detect Beyond the Words.
            </span>
          </h2>

          <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-400">
            Analyse voice recordings for conversational manipulation,
            suspicious instructions and potential impersonation patterns.
          </p>

          <button
            onClick={() => onNavigate('Analyze Audio')}
            className="action-button primary-button mt-6"
          >
            Analyse a recording
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={Activity}
          label="Backend API"
          value={loading ? 'Checking' : healthy ? 'Online' : 'Offline'}
          note={healthy ? 'Health endpoint responding' : 'Connection not confirmed'}
          color={healthy ? 'emerald' : 'red'}
        />

        <Metric
          icon={AudioLines}
          label="Audio pipeline"
          value="Available"
          note="Validation and transcription routes"
          color="violet"
        />

        <Metric
          icon={ShieldAlert}
          label="Threat analysis"
          value="Available"
          note="Transcript analysis endpoint"
          color="cyan"
        />

        <Metric
          icon={Radio}
          label="Voice authenticity"
          value="Unverified"
          note="No endpoint confirmed yet"
          color="amber"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
        <div className="panel p-5 md:p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="font-semibold">Analysis pipeline</h3>
              <p className="mt-1 text-xs text-slate-500">
                Current backend capabilities
              </p>
            </div>

            <Network size={19} className="text-violet-300" />
          </div>

          <div className="space-y-3">
            {[
              ['01', 'Audio upload & validation', '/api/v1/audio/upload', 'Implemented'],
              ['02', 'Speech transcription', '/api/v1/audio/transcribe', 'Implemented'],
              ['03', 'Threat intelligence', '/api/v1/threat-intelligence/analyze', 'Implemented'],
              ['04', 'Voice authenticity detection', 'Not connected', 'Unverified'],
            ].map(([number, name, endpoint, status], i) => (
              <div
                key={number}
                className="flex items-center gap-3 rounded-xl bg-white/[0.025] p-3"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-xs font-bold text-violet-300">
                  {number}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold">{name}</div>
                  <div className="mt-1 truncate text-[10px] text-slate-600">
                    {endpoint}
                  </div>
                </div>

                <span
                  className={`shrink-0 rounded-full px-2 py-1 text-[9px] ${i === 3
                      ? 'bg-amber-400/10 text-amber-300'
                      : 'bg-emerald-400/10 text-emerald-300'
                    }`}
                >
                  {status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="panel p-5 md:p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="font-semibold">System connection</h3>
              <p className="mt-1 text-xs text-slate-500">
                Live health endpoint
              </p>
            </div>

            <Gauge size={19} className="text-cyan-300" />
          </div>

          <div className="rounded-xl bg-white/[0.025] p-4">
            <div className="flex items-center gap-3">
              <span
                className={`h-2.5 w-2.5 rounded-full ${loading
                    ? 'bg-amber-400 animate-pulse'
                    : healthy
                      ? 'bg-emerald-400'
                      : 'bg-red-400'
                  }`}
              />

              <span className="text-sm font-semibold">
                {loading
                  ? 'Checking connection'
                  : healthy
                    ? 'Backend operational'
                    : 'Backend unreachable'}
              </span>
            </div>

            <p className="mt-3 break-all text-xs text-slate-500">
              {API}
            </p>

            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              {health?.message ||
                (loading
                  ? 'Waiting for health response.'
                  : 'Could not retrieve a successful health response.')}
            </p>
          </div>

          <button
            onClick={() => onNavigate('System Health')}
            className="action-button secondary-button mt-4 w-full"
          >
            View system health
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

function Metric({
  icon: Icon,
  label,
  value,
  note,
  color,
}: {
  icon: typeof Activity
  label: string
  value: string
  note: string
  color: string
}) {
  const colors: Record<string, string> = {
    emerald: 'text-emerald-300 bg-emerald-400/10',
    red: 'text-red-300 bg-red-400/10',
    violet: 'text-violet-300 bg-violet-400/10',
    cyan: 'text-cyan-300 bg-cyan-400/10',
    amber: 'text-amber-300 bg-amber-400/10',
  }

  return (
    <div className="panel p-4 md:p-5">
      <div className="mb-5 flex items-center justify-between">
        <span className="text-xs text-slate-500">{label}</span>

        <div className={`rounded-lg p-2 ${colors[color]}`}>
          <Icon size={17} />
        </div>
      </div>

      <div className="metric-value text-2xl font-bold">{value}</div>
      <p className="mt-2 text-[10px] text-slate-600">{note}</p>
    </div>
  )
}

function ReportView({ report }: { report: Report }) {
  const level = report.threat_level?.toLowerCase() || 'unclear'

  const levelStyle =
    level === 'high'
      ? 'border-red-400/20 bg-red-400/10 text-red-300'
      : level === 'moderate'
        ? 'border-amber-400/20 bg-amber-400/10 text-amber-300'
        : level === 'low'
          ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300'
          : 'border-slate-400/20 bg-slate-400/10 text-slate-300'

  return (
    <div className="space-y-4">
      <div className={`rounded-xl border p-4 ${levelStyle}`}>
        <div className="text-[10px] font-semibold uppercase tracking-widest">
          Threat level
        </div>

        <div className="mt-1 text-2xl font-bold capitalize">
          {level}
        </div>

        <p className="mt-2 text-xs leading-relaxed opacity-80">
          {report.summary}
        </p>
      </div>

      <div>
        <div className="mb-2 text-xs font-semibold text-slate-300">
          Indicators ({report.indicators?.length || 0})
        </div>

        {report.indicators?.length ? (
          report.indicators.map((item, i) => (
            <div
              key={i}
              className="mb-2 rounded-lg border border-white/[0.07] bg-white/[0.025] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  {item.category.replaceAll('_', ' ')}
                </span>

                <span className="text-[9px] uppercase text-amber-300">
                  {item.severity}
                </span>
              </div>

              <p className="mt-2 text-xs italic text-violet-200">
                “{item.evidence}”
              </p>

              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                {item.explanation}
              </p>
            </div>
          ))
        ) : (
          <p className="text-xs text-slate-500">
            No threat indicators were returned.
          </p>
        )}
      </div>

      <div>
        <div className="mb-2 text-xs font-semibold text-slate-300">
          Recommendations
        </div>

        <ul className="space-y-2">
          {report.recommendations?.map((item, i) => (
            <li
              key={i}
              className="flex gap-2 text-xs leading-relaxed text-slate-400"
            >
              <ShieldCheck
                size={14}
                className="mt-0.5 shrink-0 text-emerald-400"
              />
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-white/[0.07] pt-3 text-[10px] leading-relaxed text-slate-600">
        {report.disclaimer}
        <br />
        Analysis model: {report.model}
      </div>
    </div>
  )
}

export function LegacyVoiceCallPage() {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
  const authReady = Boolean(supabaseUrl && supabaseKey)
  const [status, setStatus] = useState<{ exotel_configured: boolean; stream_configured: boolean; supabase_auth_configured: boolean; call_allowlist_configured: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [signedInEmail, setSignedInEmail] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [callBusy, setCallBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refreshStatus() {
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`${API}/api/v1/exotel/status`)
      if (!response.ok) throw new Error(await apiError(response))
      setStatus(await response.json())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Exotel status.')
    } finally {
      setLoading(false)
    }
  }

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void refreshStatus() }, [])

  async function signIn() {
    if (!authReady || !email.trim() || !password) return
    setAuthBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: supabaseKey },
        body: JSON.stringify({ email: email.trim(), password }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.msg || data.message || data.error_description || 'Sign-in failed. Check your credentials.')
      if (!data.access_token || !data.user?.id) throw new Error('Supabase did not return a valid user session.')
      const verification = await fetch(`${API}/api/v1/exotel/auth-check`, {
        headers: { Authorization: `Bearer ${data.access_token}` },
        signal: AbortSignal.timeout(10000),
      })
      if (!verification.ok) {
        const detail = await apiError(verification)
        throw new Error(detail)
      }
      const authorization = await verification.json()
      if (!authorization.authenticated || !authorization.authorized) {
        throw new Error('This account is not authorised to place calls.')
      }
      setAccessToken(data.access_token)
      setSignedInEmail(data.user.email || email.trim())
      setPassword('')
      setNotice('Supabase sign-in and backend caller authorization verified. No call has been placed.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.')
    } finally { setAuthBusy(false) }
  }

  async function signOut() {
    const token = accessToken
    setAccessToken(''); setSignedInEmail(''); setNotice('')
    if (token && authReady) {
      try { await fetch(`${supabaseUrl}/auth/v1/logout`, { method: 'POST', headers: { apikey: supabaseKey, Authorization: `Bearer ${token}` } }) } catch { /* Local sign-out still succeeds. */ }
    }
  }

  async function startCall() {
    if (!accessToken || callBusy) return
    const number = phone.trim()
    if (!/^\+[1-9]\d{7,14}$/.test(number)) {
      setError('Enter a valid international phone number, including + and country code.')
      return
    }
    if (!window.confirm(`Place an outbound call to ${number}? This will initiate a real phone call.`)) return
    setCallBusy(true); setError(''); setNotice('Submitting call request…')
    try {
      const response = await fetch(`${API}/api/v1/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ to_number: number }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || data.message || `Call request failed (${response.status})`)
      setNotice(data.message || 'Call request accepted by Exotel.')
    } catch (err) {
      setNotice('')
      setError(err instanceof Error ? err.message : 'Unable to submit call request.')
    } finally { setCallBusy(false) }
  }

  const statusRows = [
    ['Exotel credentials', status?.exotel_configured],
    ['Audio stream configuration', status?.stream_configured],
    ['Supabase Auth (backend)', status?.supabase_auth_configured],
    ['Approved caller allowlist', status?.call_allowlist_configured],
    ['Supabase Auth (frontend)', authReady],
  ] as const
  const canAttemptCall = Boolean(accessToken && status?.exotel_configured && status?.stream_configured && status?.supabase_auth_configured && status?.call_allowlist_configured && authReady)

  return (
    <div className="space-y-6">
      <PageHeading eyebrow="EXOTEL INTEGRATION" title="Voice Call" subtitle="Sign in with an approved account before initiating an outbound call." />
      <div className="grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
        <section className="panel p-5 md:p-7">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-violet-500/15 p-3 text-violet-300"><Phone size={22} /></div>
            <div><h3 className="font-semibold">{accessToken ? 'Start an outbound call' : 'Authorised sign-in required'}</h3><p className="text-xs text-slate-500">Outbound calls are restricted to approved Supabase accounts.</p></div>
          </div>
          {!authReady ? (
            <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-xs leading-relaxed text-amber-200">Supabase frontend configuration is missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the Vercel project environment, then redeploy.</div>
          ) : !accessToken ? (
            <div className="space-y-3">
              <label htmlFor="voice-auth-email" className="block text-xs text-slate-400">Account email</label>
              <input id="voice-auth-email" type="email" autoComplete="username" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111321] px-4 py-3 text-sm text-white outline-none focus:border-violet-400/60" />
              <label htmlFor="voice-auth-password" className="block text-xs text-slate-400">Password</label>
              <input id="voice-auth-password" type="password" autoComplete="current-password" placeholder="Supabase account password" value={password} onChange={event => setPassword(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void signIn() }} className="w-full rounded-xl border border-white/10 bg-[#111321] px-4 py-3 text-sm text-white outline-none focus:border-violet-400/60" />
              <button type="button" onClick={() => void signIn()} disabled={authBusy || !email.trim() || !password} className="action-button primary-button mt-2 w-full">{authBusy ? 'Signing in…' : 'Sign in securely'}</button>
              <p className="text-[11px] leading-relaxed text-slate-500">Use an existing Supabase Auth account. This page does not offer public sign-up. The access token is kept in memory for this page session only.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.035] p-3"><div><p className="text-[10px] text-slate-500">SIGNED IN AS</p><p className="mt-1 text-sm text-slate-200">{signedInEmail}</p></div><button type="button" onClick={() => void signOut()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300">Sign out</button></div>
              <label htmlFor="voice-call-number" className="block text-xs text-slate-400">Destination number</label>
              <input id="voice-call-number" type="tel" autoComplete="tel" placeholder="+ country code and number" value={phone} onChange={event => setPhone(event.target.value)} className="w-full rounded-xl border border-white/10 bg-[#111321] px-4 py-3 text-sm text-white outline-none focus:border-violet-400/60" />
              <button type="button" onClick={() => void startCall()} disabled={!canAttemptCall || callBusy || !/^\+[1-9]\d{7,14}$/.test(phone.trim())} className="action-button primary-button mt-2 w-full"><Phone size={15} /> {callBusy ? 'Requesting call…' : 'Start Call'}</button>
              {!canAttemptCall && <p className="text-[11px] text-amber-200">Call initiation is unavailable until all Exotel, Supabase Auth and approved-caller settings are configured.</p>}
              <p className="text-[11px] leading-relaxed text-slate-500">A confirmation prompt appears before the backend receives the number. The backend independently validates your session and caller approval.</p>
            </div>
          )}
          {notice && <p role="status" className="mt-4 rounded-lg bg-emerald-400/[0.07] p-3 text-xs text-emerald-200">{notice}</p>}
          {error && <p role="alert" className="mt-4 rounded-lg bg-red-400/[0.07] p-3 text-xs text-red-200">{error}</p>}
        </section>
        <section className="panel p-5 md:p-7">
          <div className="mb-4 flex items-center justify-between"><h3 className="font-semibold">Integration readiness</h3><button onClick={() => void refreshStatus()} className="rounded-lg border border-white/10 p-2 text-slate-400" aria-label="Refresh Exotel status"><RefreshCw size={15} /></button></div>
          {statusRows.map(([label, configured]) => <div key={label} className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-3"><span className="text-xs text-slate-400">{label}</span><span className={`rounded-full px-2.5 py-1 text-[10px] ${loading ? 'bg-white/5 text-slate-400' : configured ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'}`}>{loading ? 'Checking' : configured ? 'Configured' : 'Missing'}</span></div>)}
          {error && !status && <p className="mt-3 text-xs text-red-300">{error}</p>}
          <p className="mt-4 text-[11px] leading-relaxed text-slate-500">Only configuration-presence flags are displayed. API credentials, service-role keys and stream tokens remain on the backend.</p>
        </section>
      </div>
    </div>
  )
}


function OtherPage({
  page,
  health,
  loading,
  onRefresh,
  busy,
  stage,
  events,
  lastActivity,
}: {
  page: Page
  health: Health | null
  loading: boolean
  onRefresh: () => void
  busy: boolean
  stage: string
  events: MonitorEvent[]
  lastActivity: number | null
}) {
  const [exotelStatus, setExotelStatus] = useState<{ exotel_configured: boolean; stream_configured: boolean; supabase_auth_configured: boolean; call_allowlist_configured: boolean } | null>(null)
  const [exotelStatusLoading, setExotelStatusLoading] = useState(false)
  const [exotelStatusError, setExotelStatusError] = useState('')

  useEffect(() => {
    if (page !== 'Settings') return
    let active = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setExotelStatusLoading(true)
    fetch(`${API}/api/v1/exotel/status`)
      .then(async response => { if (!response.ok) throw new Error(await apiError(response)); return response.json() })
      .then(data => { if (active) setExotelStatus(data) })
      .catch(error => { if (active) setExotelStatusError(error instanceof Error ? error.message : 'Unable to load Exotel status.') })
      .finally(() => { if (active) setExotelStatusLoading(false) })
    return () => { active = false }
  }, [page])

  const descriptions: Record<Page, string> = {
    'Live Workflow': 'Visual status of the currently implemented processing pipeline.',
    'System Health': 'Backend connectivity and application service availability.',
    'Call Vault': 'Consent-based browser call records, recordings and threat reports. Administrator access required.',
    'Voice Call': 'Outbound call controls and Exotel integration status.',
    'Threat Intelligence': 'Threat analysis capabilities and supported indicator categories.',
    'AI Services': 'Status of speech transcription and threat intelligence services.',
    'Event Logs': 'Operational event history. Persistent log retrieval is not yet connected.',
    'Settings': 'Frontend connection configuration and application information.',
    'Overview': '',
    'Analyze Audio': '',
  }

  const items =
    page === 'AI Services'
      ? [
        ['Speech transcription', 'Endpoint available', 'Groq Whisper integration'],
        ['Threat intelligence', 'Endpoint available', 'Transcript threat analysis'],
        ['Voice authenticity', 'Unverified', 'No confirmed API endpoint'],
        ['Language support', 'Configured', 'English and Hindi'],
      ]
      : [
        [
          'FastAPI backend',
          health?.status === 'healthy' ? 'Healthy' : 'Unreachable',
          API,
        ],
        [
          'Health endpoint',
          health?.status === 'healthy' ? 'Responding' : 'No response',
          'GET /api/v1/health',
        ],
        ['Call Vault', 'Not connected', 'Storage integration pending'],
        ['Voice authenticity', 'Unverified', 'No endpoint confirmed'],
      ]

  if (page === 'Voice Call' || page === 'Call Vault') return <LocalVoiceCall />

  if (page === 'Live Workflow') {
    return (
      <LiveWorkflow
        health={health}
        loading={loading}
        busy={busy}
        stage={stage}
        events={events}
        lastActivity={lastActivity}
        onRefresh={onRefresh}
      />
    )
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="VANISHIELD OPERATIONS"
        title={page}
        subtitle={descriptions[page]}
      />

      {page === 'Settings' && (
        <div className="panel max-w-2xl p-5">
          <h3 className="mb-3 font-semibold">Backend configuration</h3>
          <div className="text-xs text-slate-500">API base URL</div>

          <p className="mt-2 break-all rounded-lg bg-white/[0.04] p-3 text-sm text-slate-300">
            {API}
          </p>

          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Configure VITE_API_BASE_URL in your frontend .env file.
            Never put backend secrets or service-role keys in frontend
            environment variables.
          </p>
          <div className="mt-6 border-t border-white/[0.07] pt-5">
            <h3 className="mb-3 font-semibold">Exotel integration</h3>
            {[
              ['Exotel credentials', exotelStatus?.exotel_configured],
              ['Audio stream', exotelStatus?.stream_configured],
              ['Supabase Auth', exotelStatus?.supabase_auth_configured],
              ['Approved caller allowlist', exotelStatus?.call_allowlist_configured],
            ].map(([label, configured]) => (
              <div key={String(label)} className="flex items-center justify-between gap-3 border-b border-white/[0.05] py-3">
                <span className="text-xs text-slate-400">{label}</span>
                <span className={`rounded-full px-2.5 py-1 text-[10px] ${exotelStatusLoading ? 'bg-white/5 text-slate-400' : configured ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'}`}>
                  {exotelStatusLoading ? 'Checking' : configured ? 'Configured' : 'Missing / unavailable'}
                </span>
              </div>
            ))}
            {exotelStatusError && <p className="mt-3 text-xs text-red-300">{exotelStatusError}</p>}
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Only configuration presence is displayed. Secret values are never sent to the frontend.</p>
          </div>
        </div>
      )}

      {page === 'Threat Intelligence' && (
        <div className="panel p-5">
          <h3 className="mb-3 font-semibold">Supported threat categories</h3>

          <div className="flex flex-wrap gap-2">
            {[
              'Family impersonation',
              'Friend impersonation',
              'Executive impersonation',
              'Authority impersonation',
              'Identity manipulation',
              'Emotional manipulation',
              'Urgent financial demand',
              'Secrecy pressure',
              'OTP or credential request',
              'Remote access manipulation',
              'Call forwarding manipulation',
              'Suspicious link instruction',
              'Suspicious payment instruction',
              'Personal information request',
              'Other',
            ].map(x => (
              <span
                key={x}
                className="rounded-full border border-violet-400/15 bg-violet-400/[0.06] px-3 py-2 text-[11px] text-violet-200"
              >
                {x}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="panel p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Component status</h3>
            <p className="mt-1 text-xs text-slate-500">
              Only confirmed capabilities are marked as implemented.
            </p>
          </div>

          <button
            onClick={onRefresh}
            className="rounded-lg border border-white/10 p-2 text-slate-400"
          >
            <RefreshCw size={15} />
          </button>
        </div>

        <div className="space-y-2">
          {items.map(([name, status, detail]) => (
            <div
              key={name}
              className="flex flex-wrap items-center gap-3 rounded-lg bg-white/[0.025] p-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold">{name}</div>
                <div className="mt-1 break-all text-[10px] text-slate-600">
                  {detail}
                </div>
              </div>

              <span
                className={`rounded-full px-2.5 py-1 text-[10px] ${status === 'Healthy' ||
                    status === 'Ready' ||
                    status === 'Implemented' ||
                    status === 'Endpoint available' ||
                    status === 'Responding'
                    ? 'bg-emerald-400/10 text-emerald-300'
                    : status === 'Unverified' ||
                      status === 'Not connected' ||
                      status === 'Integration pending'
                      ? 'bg-amber-400/10 text-amber-300'
                      : 'bg-red-400/10 text-red-300'
                  }`}
              >
                {loading && name === 'FastAPI backend'
                  ? 'Checking'
                  : status}
              </span>
            </div>
          ))}
        </div>

        {page === 'System Health' && (
          <div className="mt-4 text-xs text-slate-500">
            Backend response: {health?.message || 'No successful response received.'}
          </div>
        )}
      </div>

      {(page === 'Call Vault' || page === 'Event Logs') && (
        <div className="panel p-5 text-center">
          <FolderOpen size={25} className="mx-auto mb-3 text-slate-600" />

          <p className="text-sm text-slate-400">
            This data source has not been connected to the frontend yet.
          </p>

          <p className="mt-2 text-xs text-slate-600">
            We will connect it after confirming the backend storage and
            retrieval routes.
          </p>
        </div>
      )}
    </div>
  )
}

function LiveWorkflow({
  health,
  loading,
  busy,
  stage,
  events,
  lastActivity,
  onRefresh,
}: {
  health: Health | null
  loading: boolean
  busy: boolean
  stage: string
  events: MonitorEvent[]
  lastActivity: number | null
  onRefresh: () => void
}) {
  const backendOnline = health?.status === 'healthy'

  const stages = [
    {
      name: 'Audio upload and validation',
      endpoint: 'POST /api/v1/audio/upload',
      start: 'Audio validation started',
      complete: 'Audio validation completed',
    },
    {
      name: 'Speech transcription',
      endpoint: 'POST /api/v1/audio/transcribe',
      start: 'Speech transcription started',
      complete: 'Speech transcription completed',
    },
    {
      name: 'Threat intelligence',
      endpoint: 'POST /api/v1/threat-intelligence/analyze',
      start: 'Threat intelligence analysis started',
      complete: 'Threat intelligence analysis completed',
    },
  ]

  const activeIndex =
    stage === 'Validating audio file'
      ? 0
      : stage === 'Transcribing audio'
        ? 1
        : stage === 'Analysing conversational threats'
          ? 2
          : -1

  const eventColors = {
    info: 'text-cyan-300',
    success: 'text-emerald-300',
    warning: 'text-amber-300',
    error: 'text-red-300',
  }

  function getStageStatus(index: number) {
    const startIndex = events.findIndex(
      event => event.message === stages[index].start
    )

    const completeIndex = events.findIndex(
      event => event.message === stages[index].complete
    )

    if (startIndex === -1) return 'Waiting'

    // Events are stored newest first.
    if (completeIndex !== -1 && completeIndex < startIndex) {
      return 'Completed'
    }

    if (busy && activeIndex === index) {
      return 'Running'
    }

    if (events[0]?.type === 'error' && startIndex < 0) {
      return 'Failed'
    }

    return 'Started'
  }

  return (
    <div className="space-y-6">
      {/* HEADER */}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageHeading
            eyebrow="REAL-TIME OPERATIONS"
            title="Live Workflow Monitor"
            subtitle="Monitor backend connectivity and audio-analysis activity."
          />

          <p className="mt-2 text-[11px] text-slate-500">
            Browser-session activity · Backend health refreshes automatically
          </p>
        </div>

        <button
          onClick={onRefresh}
          className="action-button secondary-button"
        >
          <RefreshCw size={15} />
          Refresh status
        </button>
      </div>

      {/* CONNECTION AND PROCESSING STATUS */}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="panel p-5">
          <div className="mb-3 text-xs text-slate-500">
            Backend connectivity
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`h-3 w-3 rounded-full ${loading
                  ? 'bg-amber-400 animate-pulse'
                  : backendOnline
                    ? 'bg-emerald-400'
                    : 'bg-red-400'
                }`}
            />

            <span className="text-lg font-semibold">
              {loading
                ? 'Checking...'
                : backendOnline
                  ? 'Online'
                  : 'Unavailable'}
            </span>
          </div>

          <p className="mt-3 text-xs text-slate-500">
            {health?.message || 'No successful health response received.'}
          </p>
        </div>

        <div className="panel p-5">
          <div className="mb-3 text-xs text-slate-500">
            Current processing state
          </div>

          <div className="text-lg font-semibold">
            {busy ? 'Processing' : stage === 'Analysis completed' ? 'Completed' : stage === 'Analysis failed' ? 'Failed' : 'Idle'}
          </div>

          <p className="mt-3 text-xs text-slate-500">
            {busy
              ? stage
              : stage === 'Analysis completed'
                ? 'The latest audio analysis completed.'
                : stage === 'Analysis failed'
                  ? 'The latest audio analysis failed.'
                  : 'No audio analysis currently running.'}
          </p>

          <p className="mt-2 text-[10px] text-slate-600">
            Last browser activity:{' '}
            {lastActivity
              ? new Date(lastActivity).toLocaleTimeString()
              : 'No activity recorded'}
          </p>
        </div>
      </div>

      {/* PIPELINE */}

      <div className="panel p-5 md:p-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Audio analysis pipeline</h3>
            <p className="mt-1 text-xs text-slate-500">
              Three backend processing stages
            </p>
          </div>

          <Activity size={19} className="text-violet-300" />
        </div>

        <div className="space-y-4">
          {stages.map((item, index) => {
            const status = getStageStatus(index)
            const isActive = status === 'Running'
            const isComplete = status === 'Completed'
            const isFailed = status === 'Failed'

            return (
              <div
                key={item.name}
                className="flex items-center gap-4 rounded-xl bg-white/[0.025] p-4"
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isActive
                      ? 'bg-violet-500/20 text-violet-300'
                      : isComplete
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : isFailed
                          ? 'bg-red-500/15 text-red-300'
                          : 'bg-white/[0.05] text-slate-500'
                    }`}
                >
                  {isComplete ? (
                    <ShieldCheck size={19} />
                  ) : isActive ? (
                    <RefreshCw size={19} className="animate-spin" />
                  ) : isFailed ? (
                    <X size={19} />
                  ) : (
                    <span className="text-xs font-bold">
                      0{index + 1}
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">
                    {item.name}
                  </div>

                  <div className="mt-1 break-all text-[10px] text-slate-600">
                    {item.endpoint}
                  </div>
                </div>

                <span
                  className={`shrink-0 text-[10px] ${isActive
                      ? 'text-violet-300'
                      : isComplete
                        ? 'text-emerald-300'
                        : isFailed
                          ? 'text-red-300'
                          : 'text-slate-500'
                    }`}
                >
                  {status}
                </span>
              </div>
            )
          })}
        </div>

        <p className="mt-4 text-[10px] text-slate-600">
          Stages show progress for the current browser analysis only.
          Previous completed stages are not persisted as server workflow records.
        </p>
      </div>

      {/* RECENT ACTIVITY */}

      <div className="panel p-5 md:p-6">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Recent activity</h3>
            <p className="mt-1 text-xs text-slate-500">
              Events recorded during this browser session
            </p>
          </div>

          <span className="text-xs text-slate-500">
            {events.length} events
          </span>
        </div>

        {events.length === 0 ? (
          <div className="py-10 text-center">
            <Clock3 size={27} className="mx-auto mb-3 text-slate-600" />

            <p className="text-sm text-slate-400">
              No activity recorded yet
            </p>

            <p className="mt-2 text-xs text-slate-600">
              Start an audio analysis to see workflow events here.
            </p>
          </div>
        ) : (
          <div className="max-h-[350px] space-y-2 overflow-y-auto">
            {events.map(event => (
              <div
                key={event.id}
                className="flex items-start gap-3 rounded-lg bg-white/[0.025] p-3"
              >
                <span
                  className={`mt-0.5 text-[10px] font-semibold ${eventColors[event.type]}`}
                >
                  {event.type.toUpperCase()}
                </span>

                <p className="min-w-0 flex-1 text-xs text-slate-300">
                  {event.message}
                </p>

                <span className="shrink-0 text-[10px] text-slate-600">
                  {event.time}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* INTEGRATION STATUS */}

      <div className="panel p-5">
        <h3 className="mb-4 font-semibold">Integration status</h3>

        <div className="space-y-3 text-xs">
          {[
            [
              'Backend health API',
              backendOnline
                ? 'Healthy'
                : loading
                  ? 'Checking'
                  : 'Unavailable',
            ],
            ['Audio validation', 'Implemented'],
            ['Speech transcription', 'Implemented'],
            ['Threat intelligence', 'Implemented'],
            ['Voice authenticity', 'Unverified'],
            ['Persistent event logs', 'Not connected'],
            ['Server resource metrics', 'Not implemented'],
          ].map(([name, status]) => (
            <div
              key={name}
              className="flex justify-between gap-3 border-b border-white/[0.05] pb-3"
            >
              <span className="text-slate-400">{name}</span>
              <span className="text-slate-300">{status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default App
