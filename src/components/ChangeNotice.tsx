/**
 * ChangeNotice — says what the last change did and takes it back.
 */

import { useEffect, useRef } from 'react'
import Notice from './Notice'

interface ChangeNoticeProps {
    text: string
    onUndo: () => void
}

export default function ChangeNotice({ text, onUndo }: ChangeNoticeProps) {
    const box = useRef<HTMLDivElement>(null)

    // The pressed button is often gone after its work. The keyboard then goes on from here.
    useEffect(() => {
        if (document.activeElement === document.body) box.current?.focus({ preventScroll: true })
    }, [text])

    return <Notice ref={box} text={text} action="Undo" onAction={onUndo} />
}
