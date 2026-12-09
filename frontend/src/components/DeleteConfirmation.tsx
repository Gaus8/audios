import { useEffect, useId, useRef } from 'react'
import { Trash2 } from 'lucide-react'

type Props = {
  filename: string | null
  onCancel: () => void
  onConfirm: () => void
}

export function DeleteConfirmation({ filename, onCancel, onConfirm }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const element = dialog.current
    if (filename !== null && element && !element.open) {
      element.showModal()
      cancelButton.current?.focus()
    } else if (filename === null && element?.open) {
      element.close()
    }
  }, [filename])

  return (
    <dialog ref={dialog} className="upload-dialog delete-dialog" aria-labelledby={titleId}
      aria-describedby={descriptionId} onClose={onCancel}>
      <div className="delete-dialog-content">
        <h2 id={titleId}>Eliminar transcripción</h2>
        <p id={descriptionId}>
          Se eliminarán el audio <strong>{filename}</strong> y su transcripción. Esta acción no se puede deshacer.
        </p>
        <div className="delete-dialog-actions">
          <button type="button" ref={cancelButton} className="btn" onClick={() => dialog.current?.close()}>
            Cancelar
          </button>
          <button type="button" className="btn delete-confirm" onClick={() => {
            if (!dialog.current?.open || filename === null) return
            dialog.current.close()
            onConfirm()
          }}>
            <Trash2 size={17} aria-hidden="true" /> Eliminar
          </button>
        </div>
      </div>
    </dialog>
  )
}
