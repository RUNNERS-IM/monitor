// Why: Android 는 한국어를 글자마다 끊어 「이 휴/대폰에」 · 「멈췄어/요.」처럼 낱말 가운데서 줄을 바꾼다.
// 한글 글자 사이에 줄을 바꾸지 말라는 보이지 않는 글자(U+2060)를 넣어 낱말 단위로 줄이 바뀌게 한다.
// 띄어쓰기 · 영어 · 숫자 · 기호 사이에는 넣지 않으므로 다른 언어 글은 그대로다.
const HANGUL_PAIR = /([가-힣])(?=[가-힣])/g

// Why: iOS(hangul-word 줄바꿈 포함) · Android 모두 영어 · 숫자 바로 뒤에 붙은 한글 조사 앞을 줄바꿈 자리로 본다.
// 그래서 「Remotrol을」이 「Remotrol」 / 「을 다시 켜거나」로 갈려 조사가 다음 줄 맨 앞에 왔다(2026-11-24 Remotrol 끊긴 화면).
// 영어 · 숫자 · 닫는 괄호 · 따옴표 · % 바로 뒤에 한글이 붙으면 그 사이에 U+2060 을 넣어 한 낱말로 묶는다.
const LATIN_THEN_HANGUL = /([A-Za-z0-9)\]’”%])(?=[가-힣])/g

/** 영어 · 숫자 뒤에 붙은 한글(조사 등) 앞에만 U+2060 을 넣은 글. 두 플랫폼 모두 쓴다. */
export function keepParticles(text: string) {
  return text.replace(LATIN_THEN_HANGUL, '$1⁠')
}

/** 한글 글자 사이와 영어 · 숫자 뒤 조사 앞에 U+2060 을 넣은 글. 묻는 창(Alert) · 알림처럼 글자 부품을 못 쓰는 자리에 쓴다. */
export function keepWords(text: string) {
  return keepParticles(text).replace(HANGUL_PAIR, '$1⁠')
}
