import { accountText } from './runners-account'
import { keepWords } from './runners-words'
import './runners-toast.css'

export function RunnersToast(props: {
  locale: string
  title: string
  body: string
  appIcon: string
  appIconDark?: string
  kind?: 'info' | 'success' | 'error'
  action?: { label: string; onPress: () => void }
  onHover: (paused: boolean) => void
  onClose: () => void
}) {
  const close = accountText(props.locale, 'close')
  return (
    <div className="rt-frame">
      <div
        className="rt-card"
        dir={props.locale.startsWith('ar') ? 'rtl' : 'ltr'}
        onMouseEnter={() => props.onHover(true)}
        onMouseLeave={() => props.onHover(false)}
      >
        <picture className="rt-icon">
          {props.appIconDark && (
            <source media="(prefers-color-scheme: dark)" srcSet={props.appIconDark} />
          )}
          <img src={props.appIcon} alt="" draggable={false} />
        </picture>
        <div className="rt-content">
          <div role={props.kind === 'error' ? 'alert' : 'status'}>
            <strong className="rt-title">{keepWords(props.title)}</strong>
            <div className="rt-body">{keepWords(props.body)}</div>
          </div>
          {props.action && (
            <button className="rt-action" type="button" onClick={props.action.onPress}>
              {keepWords(props.action.label)}
            </button>
          )}
        </div>
        <button
          className="rt-close"
          type="button"
          aria-label={close}
          title={close}
          onClick={props.onClose}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  )
}
