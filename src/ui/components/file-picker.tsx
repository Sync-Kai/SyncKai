// Sélecteur de fichier (page Sauvegarde, import de l'historique Netflix) : le libellé porte le style du bouton, l'input
// masqué garde le focus clavier (anneau du libellé). Le fichier choisi est remis à l'appelant, l'input vidé (même fichier
// choisi deux fois : nouvel événement).
import { buttonClass, type ButtonSize } from './button';

export interface FilePickerProps {
  label: string;
  /** Types acceptés (attribut `accept`) */
  accept: string;
  /** Défaut : secondaire ; `primary` : action principale de la surface */
  variant?: 'primary' | 'secondary';
  size?: ButtonSize;
  disabled?: boolean;
  id?: string;
  /** Clé data-focus de l'input (focus retrouvé après un rendu, useFocusFallback) */
  focusKey?: string;
  onFile: (file: File | undefined) => void;
}

export function FilePicker({ label, accept, variant = 'secondary', size = 'md', disabled = false, id, focusKey, onFile }: FilePickerProps) {
  return (
    <label
      class={`${buttonClass(variant, size)} has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-lavender ${disabled ? 'pointer-events-none opacity-50' : ''}`}
      data-file-picker=""
    >
      <input
        class="sr-only"
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        data-focus={focusKey}
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          input.value = '';
          onFile(file);
        }}
      />
      {label}
    </label>
  );
}
