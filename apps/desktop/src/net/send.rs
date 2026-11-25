// Sending a message into a chat, as the composer shows it: zorel_wire::send does the uploads and the RPC call and says
// which step failed; the sentence for that step is worded here, in the person's language (packages/i18n).
use std::path::PathBuf;

use rust_i18n::t;
use zorel_wire::{http::Http, rpc::Rpc, send::SendError};

pub async fn deliver(http: &Http, rpc: &Rpc, chat_id: &str, text: &str, files: Vec<PathBuf>) -> Result<(), String> {
    zorel_wire::send::deliver(http, rpc, chat_id, text, files)
        .await
        .map_err(words)
}

/// "Send now" from the queue (see zorel_wire::send::steer).
pub async fn steer(http: &Http, rpc: &Rpc, chat_id: &str, text: &str, files: Vec<PathBuf>) -> Result<bool, String> {
    zorel_wire::send::steer(http, rpc, chat_id, text, files)
        .await
        .map_err(words)
}

fn words(e: SendError) -> String {
    match e {
        SendError::Upload(name) => t!("composer.uploadFailed", name = name).into_owned(),
        SendError::Chat => t!("chat.sendFailed").into_owned(),
    }
}
