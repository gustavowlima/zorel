// Texts of the board editor (spec 044). Shared words stay in @zorel/i18n.
import { defineMessages } from "../../../state/messages"

export const m = defineMessages({
  en: {
    toolbar: "Board tools",
    select: "Select (V)", hand: "Pan (H)", note: "Note (N)", text: "Text (T)", rect: "Rectangle (R)", ellipse: "Ellipse (O)", diamond: "Diamond (D)",
    frame: "Frame (F)", arrow: "Arrow (A)", freehand: "Pencil (P)",
    undo: "Undo", redo: "Redo", zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit to screen", zoomLevel: "Zoom {percent}%",
    canvas: "Board canvas", editText: "Edit text",
    viewOnly: "You can look and pan, not change this board.",
    loading: "Opening the board", failed: "The board did not open.", newer: "Saved by a newer version; opened read-only.",
    // menus
    menuElement: "Board element", menuBackground: "Board background",
    edit: "Edit text", duplicate: "Duplicate", front: "Bring to front", back: "Send to back", ask: "Ask the agent", delete: "Delete", color: "Color",
    dismiss: "Got it", cut: "Cut", copy: "Copy", paste: "Paste", newImage: "Image here", insertImage: "Insert image", imageRefused: "Only images up to 20 MB can go on the board.", imageFailed: "The image could not be added. Try again.",
    newNote: "Note here", newText: "Text here", newRect: "Rectangle here", newFrame: "Frame here", fitAll: "Fit to screen",
    "color:default": "White", "color:yellow": "Yellow", "color:blue": "Blue", "color:green": "Green", "color:pink": "Pink", "color:orange": "Orange", "color:purple": "Purple", "color:gray": "Gray",
    // selection sent to the agent
    selNone: "Board", selMany: "{count} elements", "type:note": "Note", "type:text": "Text", "type:rect": "Rectangle", "type:ellipse": "Ellipse", "type:diamond": "Diamond",
    "type:arrow": "Arrow", "type:freehand": "Drawing", "type:frame": "Frame", "type:image": "Image",
    // version diff
    diffAdded: "{count} added", diffChanged: "{count} changed", diffRemoved: "{count} removed", diffSame: "No change from the previous version.", diffFirst: "First version.", diffUnreadable: "This version could not be read."
  },
  "pt-BR": {
    toolbar: "Ferramentas do quadro",
    select: "Selecionar (V)", hand: "Mover a tela (H)", note: "Nota (N)", text: "Texto (T)", rect: "Retângulo (R)", ellipse: "Elipse (O)", diamond: "Losango (D)",
    frame: "Moldura (F)", arrow: "Seta (A)", freehand: "Lápis (P)",
    undo: "Desfazer", redo: "Refazer", zoomIn: "Aproximar", zoomOut: "Afastar", fit: "Ajustar à tela", zoomLevel: "Zoom {percent}%",
    canvas: "Área do quadro", editText: "Editar texto",
    viewOnly: "Você pode olhar e mover a tela, não alterar este quadro.",
    loading: "Abrindo o quadro", failed: "O quadro não abriu.", newer: "Salvo por uma versão mais nova; aberto só para leitura.",
    menuElement: "Elemento do quadro", menuBackground: "Fundo do quadro",
    edit: "Editar texto", duplicate: "Duplicar", front: "Trazer para frente", back: "Enviar para trás", ask: "Pedir ao agente", delete: "Excluir", color: "Cor",
    dismiss: "Entendi", cut: "Recortar", copy: "Copiar", paste: "Colar", newImage: "Imagem aqui", insertImage: "Inserir imagem", imageRefused: "Só imagens de até 20 MB entram no quadro.", imageFailed: "Não foi possível adicionar a imagem. Tente de novo.",
    newNote: "Nota aqui", newText: "Texto aqui", newRect: "Retângulo aqui", newFrame: "Moldura aqui", fitAll: "Ajustar à tela",
    "color:default": "Branco", "color:yellow": "Amarelo", "color:blue": "Azul", "color:green": "Verde", "color:pink": "Rosa", "color:orange": "Laranja", "color:purple": "Roxo", "color:gray": "Cinza",
    selNone: "Quadro", selMany: "{count} elementos", "type:note": "Nota", "type:text": "Texto", "type:rect": "Retângulo", "type:ellipse": "Elipse", "type:diamond": "Losango",
    "type:arrow": "Seta", "type:freehand": "Desenho", "type:frame": "Moldura", "type:image": "Imagem",
    diffAdded: "{count} adicionados", diffChanged: "{count} alterados", diffRemoved: "{count} removidos", diffSame: "Sem mudanças em relação à versão anterior.", diffFirst: "Primeira versão.", diffUnreadable: "Não foi possível ler esta versão."
  }
})
