import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { BadgePanda, RunnersMark, accountText, type AccountMenuItem } from './runners-account'
import { MENU_ACCOUNT_TEXT, type MenuAccountLocale } from './runners-menu-account-text'
import './runners-menu.css'
import './runners-menu-account.css'

export type MenuAccountState =
  | { status: 'checking' | 'failed' | 'signed-out' }
  | { status: 'signed-in'; email: string; nickname?: string; sharedLogin?: boolean }

export type MenuAccountSide = 'left' | 'right'

type MenuAccountRowProps = {
  state: MenuAccountState
  locale: MenuAccountLocale
  open: boolean
  side?: MenuAccountSide
  avatar?: ReactNode
  trailing?: ReactNode
  settingsIcon?: ReactNode
  signOutIcon?: ReactNode
  items?: readonly AccountMenuItem[]
  onOpenChange: (open: boolean, anchor: DOMRect) => void
  onSignIn: () => void
  onRetry: () => void
  onSettings: () => void
  onSignOut: () => void
}

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m6 4 4 4-4 4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function MenuAccountRow(props: MenuAccountRowProps) {
  const { state, locale, onOpenChange } = props
  const text = MENU_ACCOUNT_TEXT[locale]
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const signedIn = state.status === 'signed-in'
  const visible = signedIn && props.open

  function setOpen(open: boolean, restoreFocus = false): void {
    const current = trigger.current
    if (current) {
      onOpenChange(open, current.getBoundingClientRect())
      if (restoreFocus) {
        current.focus()
      }
    }
  }

  useEffect(() => {
    if (props.open && !signedIn && root.current) {
      onOpenChange(false, root.current.getBoundingClientRect())
    }
  }, [props.open, signedIn, onOpenChange])

  useEffect(() => {
    const region = root.current
    if (!visible || !region) {
      return
    }
    list.current?.querySelector('button')?.focus()
    const doc = region.ownerDocument
    const hide = (event: PointerEvent) => {
      if (event.target instanceof Node && !region.contains(event.target)) {
        onOpenChange(false, region.getBoundingClientRect())
      }
    }
    doc.addEventListener('pointerdown', hide, true)
    return () => doc.removeEventListener('pointerdown', hide, true)
  }, [visible, onOpenChange])

  function handleMenuKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false, true)
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return
    }
    const rows = [...event.currentTarget.querySelectorAll('button')]
    if (!rows.length) {
      return
    }
    event.preventDefault()
    const index = event.target instanceof HTMLButtonElement ? rows.indexOf(event.target) : 0
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? rows.length - 1
          : (index + rows.length + (event.key === 'ArrowDown' ? 1 : -1)) % rows.length
    rows[next].focus()
  }

  const avatar = props.avatar ?? <BadgePanda />
  return (
    <div ref={root} className="rm-account">
      {state.status === 'checking' || state.status === 'failed' ? (
        <div className="rm-item rm-account-status" role="status">
          <RunnersMark size={20} />
          <span
            className="rm-label"
            title={state.status === 'failed' ? text.failed : text.checking}
          >
            {state.status === 'failed' ? text.failed : text.checking}
          </span>
          {state.status === 'failed' && (
            <button className="rm-account-retry" type="button" onClick={props.onRetry}>
              {text.retry}
            </button>
          )}
        </div>
      ) : (
        <button
          ref={trigger}
          type="button"
          className="rm-item rm-account-trigger"
          aria-haspopup={signedIn ? 'menu' : undefined}
          aria-expanded={signedIn ? visible : undefined}
          aria-controls={visible ? menuId : undefined}
          title={signedIn ? state.nickname || state.email : text.signIn}
          onClick={() => (signedIn ? setOpen(!visible) : props.onSignIn())}
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight' && signedIn && !visible) {
              event.preventDefault()
              setOpen(true)
            }
          }}
        >
          {signedIn ? (
            <span className="rm-account-avatar">{avatar}</span>
          ) : (
            <RunnersMark size={20} />
          )}
          <bdi className="rm-label">{signedIn ? state.nickname || state.email : text.signIn}</bdi>
          <span className="rm-trailing">
            {props.trailing}
            <Arrow />
          </span>
        </button>
      )}
      {visible && (
        <div
          ref={list}
          className="rm-account-submenu"
          data-side={props.side ?? 'right'}
          role="menu"
          aria-label={accountText(locale, 'title')}
          id={menuId}
          onKeyDown={handleMenuKey}
        >
          <div className="rm-account-identity">
            <span className="rm-account-avatar">{avatar}</span>
            <div>
              {state.nickname && <strong>{state.nickname}</strong>}
              <bdi title={state.email}>{state.email}</bdi>
            </div>
          </div>
          {(
            props.items ?? [
              { label: text.settings, icon: props.settingsIcon, onSelect: props.onSettings },
              {
                label: accountText(locale, state.sharedLogin ? 'signOutAll' : 'signOut'),
                icon: props.signOutIcon,
                onSelect: props.onSignOut
              }
            ]
          ).map((item) => (
            <button
              key={item.label}
              className="rm-item"
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
            >
              {item.icon}
              <span className="rm-label">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
