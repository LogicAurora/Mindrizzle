use anyhow::{Context, Result};
use serde_json::{Value, json};

const BLOCK_GAP: f64 = 32.0;
const MIN_WIDTH: f64 = 160.0;
const MIN_HEIGHT: f64 = 120.0;
const MAX_SIZE: f64 = 1200.0;

pub(crate) fn append_screenshot(
    content: &str,
    uuid: &str,
    image_width: u32,
    image_height: u32,
    alt: &str,
) -> Result<String> {
    let mut canvas = parse_canvas(content)?;
    let (width, height) = image_block_size(image_width, image_height)?;
    let (x, y) = free_spot(&canvas, width, height);
    let item = json!({
        "uuid": uuid,
        "component": "ImageBlock",
        "config": {
            "path": "image.png",
            "mime": "image/png",
            "alt": alt.chars().take(500).collect::<String>(),
            "fit": "contain",
            "autoSize": false
        },
        "layout": { "x": x, "y": y, "w": width, "h": height },
        "arranged": true
    });
    canvas["items"]
        .as_array_mut()
        .context("笔记画布缺少 items 数组")?
        .push(item);
    serde_json::to_string(&canvas).context("序列化笔记画布")
}

fn parse_canvas(content: &str) -> Result<Value> {
    if content.trim().is_empty() {
        return Ok(
            json!({ "origin": { "x": 0, "y": 0 }, "items": [], "links": [], "annotations": [] }),
        );
    }
    let parsed: Value = serde_json::from_str(content).context("解析笔记画布 JSON")?;
    let mut canvas = if parsed.is_array() {
        json!({ "origin": { "x": 0, "y": 0 }, "items": parsed, "links": [], "annotations": [] })
    } else {
        parsed
    };
    if !canvas.is_object() {
        anyhow::bail!("笔记画布 JSON 结构无效");
    }
    if !canvas.get("items").is_some_and(Value::is_array) {
        canvas["items"] = json!([]);
    }
    Ok(canvas)
}

fn image_block_size(image_width: u32, image_height: u32) -> Result<(f64, f64)> {
    if image_width == 0 || image_height == 0 {
        anyhow::bail!("截图尺寸无效");
    }
    let scale = (MAX_SIZE / f64::from(image_width))
        .min(MAX_SIZE / f64::from(image_height))
        .min(1.0);
    let width = (f64::from(image_width) * scale)
        .clamp(MIN_WIDTH, MAX_SIZE)
        .round();
    let height = (f64::from(image_height) * scale)
        .clamp(MIN_HEIGHT, MAX_SIZE)
        .round();
    Ok((width, height))
}

fn free_spot(canvas: &Value, width: f64, height: f64) -> (f64, f64) {
    let items = canvas["items"].as_array().expect("items validated");
    if items.is_empty() {
        return (0.0, 0.0);
    }
    let bounds = items.iter().filter_map(read_bounds).collect::<Vec<_>>();
    let left = bounds
        .iter()
        .map(|item| item.0)
        .fold(f64::INFINITY, f64::min);
    let mut rows = bounds
        .iter()
        .map(|item| item.1 + item.3 + BLOCK_GAP)
        .collect::<Vec<_>>();
    rows.sort_by(f64::total_cmp);
    rows.dedup();
    for y in rows {
        for column in 0..=bounds.len() {
            let x = left + column as f64 * (width + BLOCK_GAP);
            let overlaps = bounds.iter().any(|item| {
                x < item.0 + item.2
                    && x + width > item.0
                    && y < item.1 + item.3
                    && y + height > item.1
            });
            if !overlaps {
                return (x.round(), y.round());
            }
        }
    }
    (
        left,
        bounds
            .iter()
            .map(|item| item.1 + item.3)
            .fold(0.0, f64::max)
            + BLOCK_GAP,
    )
}

fn read_bounds(item: &Value) -> Option<(f64, f64, f64, f64)> {
    let layout = item.get("layout")?;
    Some((
        layout.get("x")?.as_f64()?,
        layout.get("y")?.as_f64()?,
        layout.get("w")?.as_f64()?,
        layout.get("h")?.as_f64()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appends_image_after_existing_blocks_and_preserves_canvas_data() {
        let content = json!({
            "origin": { "x": 4, "y": 8 },
            "items": [{ "uuid": "old", "layout": { "x": 0, "y": 0, "w": 100, "h": 100 } }],
            "links": [{ "from": "old", "to": "other" }],
            "annotations": [{ "text": "keep" }]
        })
        .to_string();

        let appended = append_screenshot(&content, "new-uuid", 1920, 1080, "screen note").unwrap();
        let canvas: Value = serde_json::from_str(&appended).unwrap();
        let image = &canvas["items"][1];

        assert_eq!(canvas["items"].as_array().unwrap().len(), 2);
        assert_eq!(canvas["links"][0]["from"], "old");
        assert_eq!(canvas["annotations"][0]["text"], "keep");
        assert_eq!(image["layout"]["x"], 0.0);
        assert_eq!(image["layout"]["y"], 132.0);
        assert_eq!(image["layout"]["w"], 1200.0);
        assert_eq!(image["layout"]["h"], 675.0);
        assert_eq!(image["config"]["path"], "image.png");
        assert_eq!(image["config"]["alt"], "screen note");
    }

    #[test]
    fn accepts_legacy_item_array() {
        let appended = append_screenshot("[]", "new-uuid", 320, 180, "").unwrap();
        let canvas: Value = serde_json::from_str(&appended).unwrap();

        assert_eq!(canvas["items"].as_array().unwrap().len(), 1);
        assert_eq!(canvas["items"][0]["layout"]["w"], 320.0);
        assert!(canvas["links"].is_array());
    }
}
