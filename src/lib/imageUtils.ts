export function floodFill(
  imageData: ImageData,
  startX: number,
  startY: number,
  tolerance = 50
): Uint8Array {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  
  const startIdx = (startY * width + startX) * 4;
  const sr = data[startIdx];
  const sg = data[startIdx + 1];
  const sb = data[startIdx + 2];
  const sa = data[startIdx + 3];

  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height * 2);
  let head = 0;
  let tail = 0;
  
  queue[tail++] = startX;
  queue[tail++] = startY;
  mask[startY * width + startX] = 1;
  
  const colorMatch = (idx: number) => {
    const p = idx * 4;
    return Math.abs(data[p] - sr) <= tolerance &&
           Math.abs(data[p+1] - sg) <= tolerance &&
           Math.abs(data[p+2] - sb) <= tolerance &&
           Math.abs(data[p+3] - sa) <= tolerance;
  };

  while (head < tail) {
    const x = queue[head++];
    const y = queue[head++];
    
    const neighbors = [
      [x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]
    ];
    
    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const nIdx = ny * width + nx;
        if (mask[nIdx] === 0 && colorMatch(nIdx)) {
          mask[nIdx] = 1;
          queue[tail++] = nx;
          queue[tail++] = ny;
        }
      }
    }
  }
  return mask;
}

export function applyHighlight(
  originalData: ImageData,
  mask: Uint8Array,
  highlightColor: [number, number, number, number] = [255, 0, 0, 128] // Semi-transparent red
): ImageData {
  const result = new ImageData(
    new Uint8ClampedArray(originalData.data),
    originalData.width,
    originalData.height
  );
  
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 1) {
      const idx = i * 4;
      // Alpha blending
      const alpha = highlightColor[3] / 255;
      result.data[idx] = Math.round(highlightColor[0] * alpha + result.data[idx] * (1 - alpha));
      result.data[idx + 1] = Math.round(highlightColor[1] * alpha + result.data[idx + 1] * (1 - alpha));
      result.data[idx + 2] = Math.round(highlightColor[2] * alpha + result.data[idx + 2] * (1 - alpha));
      // Keep original alpha
    }
  }
  return result;
}

export function dilateMask(mask: Uint8Array, width: number, height: number, radius: number = 3): Uint8Array {
  let current = new Uint8Array(mask);
  for (let pass = 0; pass < radius; pass++) {
    const next = new Uint8Array(current);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (current[y * width + x]) {
          if (x > 0) next[y * width + x - 1] = 1;
          if (x < width - 1) next[y * width + x + 1] = 1;
          if (y > 0) next[(y - 1) * width + x] = 1;
          if (y < height - 1) next[(y + 1) * width + x] = 1;
          if (x > 0 && y > 0) next[(y - 1) * width + x - 1] = 1;
          if (x < width - 1 && y > 0) next[(y - 1) * width + x + 1] = 1;
          if (x > 0 && y < height - 1) next[(y + 1) * width + x - 1] = 1;
          if (x < width - 1 && y < height - 1) next[(y + 1) * width + x + 1] = 1;
        }
      }
    }
    current = next;
  }
  return current;
}

export function getBackgroundMask(imageData: ImageData): Uint8Array {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height * 2);
  let head = 0;
  let tail = 0;

  const isWhite = (idx: number) => {
    const p = idx * 4;
    return data[p] > 200 && data[p+1] > 200 && data[p+2] > 200;
  };

  // Seed from all edges
  for (let x = 0; x < width; x++) {
    if (isWhite(x) && mask[x] === 0) {
      mask[x] = 1;
      queue[tail++] = x;
      queue[tail++] = 0;
    }
    const bottomIdx = (height - 1) * width + x;
    if (isWhite(bottomIdx) && mask[bottomIdx] === 0) {
      mask[bottomIdx] = 1;
      queue[tail++] = x;
      queue[tail++] = height - 1;
    }
  }
  for (let y = 0; y < height; y++) {
    const leftIdx = y * width;
    if (isWhite(leftIdx) && mask[leftIdx] === 0) {
      mask[leftIdx] = 1;
      queue[tail++] = 0;
      queue[tail++] = y;
    }
    const rightIdx = y * width + (width - 1);
    if (isWhite(rightIdx) && mask[rightIdx] === 0) {
      mask[rightIdx] = 1;
      queue[tail++] = width - 1;
      queue[tail++] = y;
    }
  }

  while (head < tail) {
    const x = queue[head++];
    const y = queue[head++];
    const neighbors = [[x+1, y], [x-1, y], [x, y+1], [x, y-1]];
    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const nIdx = ny * width + nx;
        if (mask[nIdx] === 0 && isWhite(nIdx)) {
          mask[nIdx] = 1;
          queue[tail++] = nx;
          queue[tail++] = ny;
        }
      }
    }
  }
  return mask;
}

export function applySmartRemoval(
  originalData: ImageData,
  selectedMask: Uint8Array,
  backgroundMask: Uint8Array
): ImageData {
  const width = originalData.width;
  const height = originalData.height;
  const result = new ImageData(new Uint8ClampedArray(originalData.data), width, height);
  const data = originalData.data;

  // 1. Check if background is selected
  let bgOverlap = 0;
  let bgTotal = 0;
  for (let i = 0; i < width * height; i++) {
    if (backgroundMask[i] === 1) {
      bgTotal++;
      if (selectedMask[i] === 1) bgOverlap++;
    }
  }
  const isBgSelected = bgTotal > 0 && (bgOverlap / bgTotal > 0.5);

  // 2. Create filledSelectedMask (Fill holes in selectedMask)
  const filledSelectedMask = new Uint8Array(width * height);
  if (isBgSelected) {
    for (let i = 0; i < width * height; i++) {
      filledSelectedMask[i] = selectedMask[i];
    }
  } else {
    const outsideMask = new Uint8Array(width * height);
    const queue = new Int32Array(width * height * 2);
    let head = 0;
    let tail = 0;

    for (let i = 0; i < width * height; i++) {
      if (backgroundMask[i] === 1 && selectedMask[i] === 0) {
        outsideMask[i] = 1;
        queue[tail++] = i % width;
        queue[tail++] = Math.floor(i / width);
      }
    }

    while (head < tail) {
      const x = queue[head++];
      const y = queue[head++];
      
      const neighbors = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
      for (const [nx, ny] of neighbors) {
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          const nIdx = ny * width + nx;
          if (outsideMask[nIdx] === 0 && selectedMask[nIdx] === 0) {
            outsideMask[nIdx] = 1;
            queue[tail++] = nx;
            queue[tail++] = ny;
          }
        }
      }
    }

    for (let i = 0; i < width * height; i++) {
      if (outsideMask[i] === 0) {
        filledSelectedMask[i] = 1;
      }
    }
  }

  // 3. Identify "Other Internal" white pixels
  const otherInternal = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p+1];
    const b = data[p+2];
    
    // A pixel is considered "white space" if it's bright enough
    const isWhite = r > 200 && g > 200 && b > 200;
    
    // MUST use filledSelectedMask to exclude white holes inside the selection
    if (isWhite && filledSelectedMask[i] === 0 && backgroundMask[i] === 0) {
      otherInternal[i] = 1;
    }
  }

  // 4. Create Protection Zone (dilate otherInternal)
  // Radius 6 is strong enough to protect thick shared borders and their anti-aliasing
  const protectionZone = dilateMask(otherInternal, width, height, 6);

  // 5. Create Removal Zone (dilate filledSelectedMask)
  // Radius 7 ensures it slightly overlaps the protection zone and fully covers outer borders
  const removalZone = dilateMask(filledSelectedMask, width, height, 7);

  // 6. Apply removal
  for (let i = 0; i < width * height; i++) {
    // If it's in the removal zone but NOT protected by another internal part
    if (removalZone[i] === 1 && protectionZone[i] === 0) {
      const pIdx = i * 4;
      result.data[pIdx] = 255;
      result.data[pIdx + 1] = 255;
      result.data[pIdx + 2] = 255;
      result.data[pIdx + 3] = 255;
    }
  }

  return result;
}

export function applyRemoval(
  originalData: ImageData,
  mask: Uint8Array,
  fillColor: [number, number, number, number] = [255, 255, 255, 255] // White
): ImageData {
  const result = new ImageData(
    new Uint8ClampedArray(originalData.data),
    originalData.width,
    originalData.height
  );
  
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 1) {
      const p = i * 4;
      result.data[p] = fillColor[0];
      result.data[p + 1] = fillColor[1];
      result.data[p + 2] = fillColor[2];
      result.data[p + 3] = fillColor[3];
    }
  }
  
  return result;
}

export function getLineMask(imageData: ImageData, threshold: number = 150): Uint8Array {
  const data = imageData.data;
  const mask = new Uint8Array(imageData.width * imageData.height);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    // Dark pixel -> line (1)
    if (data[p] < threshold && data[p + 1] < threshold && data[p + 2] < threshold) {
      mask[i] = 1;
    }
  }
  return mask;
}

export function zhangSuenThinning(image: Uint8Array, width: number, height: number): Uint8Array {
  let img = new Uint8Array(image);
  let marker = new Uint8Array(image.length);
  let hasChanged = true;

  while (hasChanged) {
    hasChanged = false;
    // Step 1
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        if (img[y * width + x] === 1) {
          const p2 = img[(y - 1) * width + x];
          const p3 = img[(y - 1) * width + x + 1];
          const p4 = img[y * width + x + 1];
          const p5 = img[(y + 1) * width + x + 1];
          const p6 = img[(y + 1) * width + x];
          const p7 = img[(y + 1) * width + x - 1];
          const p8 = img[y * width + x - 1];
          const p9 = img[(y - 1) * width + x - 1];

          let A = (p2 == 0 && p3 == 1 ? 1 : 0) + (p3 == 0 && p4 == 1 ? 1 : 0) +
                  (p4 == 0 && p5 == 1 ? 1 : 0) + (p5 == 0 && p6 == 1 ? 1 : 0) +
                  (p6 == 0 && p7 == 1 ? 1 : 0) + (p7 == 0 && p8 == 1 ? 1 : 0) +
                  (p8 == 0 && p9 == 1 ? 1 : 0) + (p9 == 0 && p2 == 1 ? 1 : 0);
          let B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          let m1 = p2 * p4 * p6;
          let m2 = p4 * p6 * p8;

          if (A === 1 && (B >= 2 && B <= 6) && m1 === 0 && m2 === 0) {
            marker[y * width + x] = 1;
            hasChanged = true;
          }
        }
      }
    }
    for (let i = 0; i < img.length; i++) { if (marker[i]) { img[i] = 0; marker[i] = 0; } }

    // Step 2
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        if (img[y * width + x] === 1) {
          const p2 = img[(y - 1) * width + x];
          const p3 = img[(y - 1) * width + x + 1];
          const p4 = img[y * width + x + 1];
          const p5 = img[(y + 1) * width + x + 1];
          const p6 = img[(y + 1) * width + x];
          const p7 = img[(y + 1) * width + x - 1];
          const p8 = img[y * width + x - 1];
          const p9 = img[(y - 1) * width + x - 1];

          let A = (p2 == 0 && p3 == 1 ? 1 : 0) + (p3 == 0 && p4 == 1 ? 1 : 0) +
                  (p4 == 0 && p5 == 1 ? 1 : 0) + (p5 == 0 && p6 == 1 ? 1 : 0) +
                  (p6 == 0 && p7 == 1 ? 1 : 0) + (p7 == 0 && p8 == 1 ? 1 : 0) +
                  (p8 == 0 && p9 == 1 ? 1 : 0) + (p9 == 0 && p2 == 1 ? 1 : 0);
          let B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          let m1 = p2 * p4 * p8;
          let m2 = p2 * p6 * p8;

          if (A === 1 && (B >= 2 && B <= 6) && m1 === 0 && m2 === 0) {
            marker[y * width + x] = 1;
            hasChanged = true;
          }
        }
      }
    }
    for (let i = 0; i < img.length; i++) { if (marker[i]) { img[i] = 0; marker[i] = 0; } }
  }
  return img;
}

export function findJunctions(skeleton: Uint8Array, width: number, height: number): Uint8Array {
  const junctions = new Uint8Array(skeleton.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (skeleton[y * width + x] === 1) {
        const p2 = skeleton[(y - 1) * width + x];
        const p3 = skeleton[(y - 1) * width + x + 1];
        const p4 = skeleton[y * width + x + 1];
        const p5 = skeleton[(y + 1) * width + x + 1];
        const p6 = skeleton[(y + 1) * width + x];
        const p7 = skeleton[(y + 1) * width + x - 1];
        const p8 = skeleton[y * width + x - 1];
        const p9 = skeleton[(y - 1) * width + x - 1];

        let A = (p2 == 0 && p3 == 1 ? 1 : 0) + (p3 == 0 && p4 == 1 ? 1 : 0) +
                (p4 == 0 && p5 == 1 ? 1 : 0) + (p5 == 0 && p6 == 1 ? 1 : 0) +
                (p6 == 0 && p7 == 1 ? 1 : 0) + (p7 == 0 && p8 == 1 ? 1 : 0) +
                (p8 == 0 && p9 == 1 ? 1 : 0) + (p9 == 0 && p2 == 1 ? 1 : 0);

        if (A >= 3) {
          junctions[y * width + x] = 1;
          // Mark immediate neighbors to create a thicker junction zone
          junctions[(y - 1) * width + x] = 1;
          junctions[(y + 1) * width + x] = 1;
          junctions[y * width + x - 1] = 1;
          junctions[y * width + x + 1] = 1;
        }
      }
    }
  }
  return junctions;
}

export function selectLineSegment(
  skeleton: Uint8Array,
  junctions: Uint8Array,
  startX: number,
  startY: number,
  width: number,
  height: number
): Uint8Array {
  const mask = new Uint8Array(skeleton.length);
  
  let bestDist = Infinity;
  let bestX = -1, bestY = -1;
  const searchRadius = 15;
  for (let dy = -searchRadius; dy <= searchRadius; dy++) {
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const nx = startX + dx;
      const ny = startY + dy;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        if (skeleton[ny * width + nx] === 1) {
          const dist = dx * dx + dy * dy;
          if (dist < bestDist) {
            bestDist = dist;
            bestX = nx;
            bestY = ny;
          }
        }
      }
    }
  }

  if (bestX === -1) return mask;
  if (junctions[bestY * width + bestX] === 1) return mask;

  const queue = new Int32Array(width * height * 2);
  let head = 0, tail = 0;
  
  queue[tail++] = bestX;
  queue[tail++] = bestY;
  mask[bestY * width + bestX] = 1;

  while (head < tail) {
    const x = queue[head++];
    const y = queue[head++];

    const neighbors = [
      [x+1, y], [x-1, y], [x, y+1], [x, y-1], 
      [x+1, y+1], [x-1, y-1], [x+1, y-1], [x-1, y+1]
    ];
    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const idx = ny * width + nx;
        if (skeleton[idx] === 1 && mask[idx] === 0) {
          mask[idx] = 1;
          // Stop propagating if it's a junction
          if (junctions[idx] === 0) {
            queue[tail++] = nx;
            queue[tail++] = ny;
          }
        }
      }
    }
  }
  return mask;
}

// Helper function to compute Chamfer Distance Transform
function computeDistanceTransform(mask: Uint8Array, width: number, height: number): Float32Array {
  const dist = new Float32Array(width * height).fill(9999);
  
  // Initialize
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 1) dist[i] = 0;
  }
  
  // Forward pass (top-left to bottom-right)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (dist[i] === 0) continue;
      
      let minD = dist[i];
      if (x > 0) minD = Math.min(minD, dist[i - 1] + 1);
      if (y > 0) minD = Math.min(minD, dist[i - width] + 1);
      if (x > 0 && y > 0) minD = Math.min(minD, dist[i - width - 1] + 1.414);
      if (x < width - 1 && y > 0) minD = Math.min(minD, dist[i - width + 1] + 1.414);
      dist[i] = minD;
    }
  }
  
  // Backward pass (bottom-right to top-left)
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      let minD = dist[i];
      
      if (x < width - 1) minD = Math.min(minD, dist[i + 1] + 1);
      if (y < height - 1) minD = Math.min(minD, dist[i + width] + 1);
      if (x < width - 1 && y < height - 1) minD = Math.min(minD, dist[i + width + 1] + 1.414);
      if (x > 0 && y < height - 1) minD = Math.min(minD, dist[i + width - 1] + 1.414);
      dist[i] = minD;
    }
  }
  
  return dist;
}

export function applySmartLineRemoval(
  originalData: ImageData,
  selectedSkeleton: Uint8Array,
  fullSkeleton: Uint8Array,
  width: number,
  height: number
): ImageData {
  const result = new ImageData(
    new Uint8ClampedArray(originalData.data),
    width,
    height
  );

  const unselectedSkeleton = new Uint8Array(fullSkeleton.length);
  for (let i = 0; i < fullSkeleton.length; i++) {
    if (fullSkeleton[i] === 1 && selectedSkeleton[i] === 0) {
      unselectedSkeleton[i] = 1;
    }
  }

  const distToSelected = computeDistanceTransform(selectedSkeleton, width, height);
  const distToUnselected = computeDistanceTransform(unselectedSkeleton, width, height);

  const MAX_RADIUS = 8; // Maximum distance to affect
  const CORE_RADIUS = 2; // Distance to completely erase

  for (let i = 0; i < width * height; i++) {
    const dSel = distToSelected[i];
    const dUnsel = distToUnselected[i];

    if (dSel < MAX_RADIUS) {
      // Protection: if closer to an unselected line (with a small buffer for smooth junction blending)
      if (dUnsel <= dSel + 1) {
        continue;
      }

      // Feathering logic
      let eraseFactor = 0;
      if (dSel <= CORE_RADIUS) {
        eraseFactor = 1.0;
      } else {
        // Linear fade out from CORE_RADIUS to MAX_RADIUS
        eraseFactor = 1.0 - ((dSel - CORE_RADIUS) / (MAX_RADIUS - CORE_RADIUS));
      }

      const p = i * 4;
      const r = originalData.data[p];
      const g = originalData.data[p + 1];
      const b = originalData.data[p + 2];

      // Blend towards white
      result.data[p] = Math.round(r + (255 - r) * eraseFactor);
      result.data[p + 1] = Math.round(g + (255 - g) * eraseFactor);
      result.data[p + 2] = Math.round(b + (255 - b) * eraseFactor);
      // Alpha remains unchanged
    }
  }

  return result;
}

export function getSmartLineMask(
  selectedSkeleton: Uint8Array,
  fullSkeleton: Uint8Array,
  fullLineMask: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const unselectedSkeleton = new Uint8Array(fullSkeleton.length);
  for (let i = 0; i < fullSkeleton.length; i++) {
    if (fullSkeleton[i] === 1 && selectedSkeleton[i] === 0) {
      unselectedSkeleton[i] = 1;
    }
  }

  const distToSelected = computeDistanceTransform(selectedSkeleton, width, height);
  const distToUnselected = computeDistanceTransform(unselectedSkeleton, width, height);

  const MAX_RADIUS = 8;
  const finalMask = new Uint8Array(fullSkeleton.length);

  for (let i = 0; i < finalMask.length; i++) {
    const dSel = distToSelected[i];
    const dUnsel = distToUnselected[i];

    // Highlight area that will be affected, protecting junctions
    if (dSel < MAX_RADIUS && dUnsel > dSel + 1) {
      finalMask[i] = 1;
    }
  }
  return finalMask;
}

