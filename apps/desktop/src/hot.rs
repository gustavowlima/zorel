// Hot-patching in development (`bun run native:hot`, feature `hotreload`): Subsecond swaps function bodies in the
// running app. A view's render goes through `hot::call` so the new body runs on the next frame, and every patch asks
// the windows to redraw. Without the feature, `call` is a plain call and nothing else exists.

/// Runs `f` through Subsecond's jump table (the patched version, if any).
#[inline(always)]
pub fn call<O>(f: impl FnMut() -> O) -> O {
    #[cfg(feature = "hotreload")]
    {
        subsecond::call(f)
    }
    #[cfg(not(feature = "hotreload"))]
    {
        let mut f = f;
        f()
    }
}

/// Connects to `dx`'s devserver and redraws every window when a patch lands.
#[cfg(feature = "hotreload")]
pub fn install(cx: &mut gpui_kit::App) {
    let (patched, mut patches) = tokio::sync::mpsc::unbounded_channel::<()>();
    subsecond::register_handler(std::sync::Arc::new(move || {
        let _ = patched.send(());
    }));
    dioxus_devtools::connect_subsecond();
    cx.spawn(async move |cx| {
        while patches.recv().await.is_some() {
            let _ = cx.update(|cx| cx.refresh_windows());
        }
    })
    .detach();
}

#[cfg(test)]
mod tests {
    // A view whose `render` draws its body itself is not hot-patched: every `impl Render` outside a test module goes
    // through `crate::hot::call(|| self.<body>(…))` (AGENTS.md, Architecture constraints). This fails on a new view that
    // skips it.
    #[test]
    fn every_view_renders_through_the_reload_point() {
        let mut missing = Vec::new();
        visit(
            &std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut missing,
        );
        assert!(missing.is_empty(), "views that skip crate::hot::call: {missing:?}");
    }

    fn visit(dir: &std::path::Path, missing: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).expect("the src folder").flatten() {
            let path = entry.path();
            if path.is_dir() {
                visit(&path, missing);
            } else if path.extension().is_some_and(|e| e == "rs") {
                let text = std::fs::read_to_string(&path).expect("a source file");
                let live = text.split("#[cfg(test)]").next().unwrap_or("");
                if live.matches("impl Render for").count() > live.matches("hot::call(|| self.").count() {
                    missing.push(path.display().to_string());
                }
            }
        }
    }
}
