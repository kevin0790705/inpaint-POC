import React, { useState, useRef } from 'react';
import { Upload, Eraser, Loader2, Image as ImageIcon, RefreshCcw, MousePointer2, Scissors, ZoomIn, ZoomOut, Maximize, PlusSquare, Trash2, Save, History, Download, Zap } from 'lucide-react';
import { 
  floodFill, 
  applyHighlight, 
  applySmartRemoval, 
  getBackgroundMask, 
  applyRemoval,
  getLineMask,
  zhangSuenThinning,
  findJunctions,
  selectLineSegment,
  getSmartLineMask,
  applySmartLineRemoval
} from './lib/imageUtils';

export default function App() {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [mask, setMask] = useState<Uint8Array | null>(null);
  const [backgroundMask, setBackgroundMask] = useState<Uint8Array | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'region' | 'line' | 'eraser'>('region');
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [eraserSize, setEraserSize] = useState<number>(15);
  const [isDrawing, setIsDrawing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [hasSavedState, setHasSavedState] = useState(false);
  
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const originalImageDataRef = useRef<ImageData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedImageDataRef = useRef<ImageData | null>(null);

  const lineMaskRef = useRef<Uint8Array | null>(null);
  const fullLineMaskRef = useRef<Uint8Array | null>(null);
  const skeletonRef = useRef<Uint8Array | null>(null);
  const junctionsRef = useRef<Uint8Array | null>(null);

  const calculateLineData = (imageData: ImageData) => {
    const width = imageData.width;
    const height = imageData.height;
    
    const coreLineMask = getLineMask(imageData, 150);
    lineMaskRef.current = coreLineMask;
    
    const fullLineMask = getLineMask(imageData, 240);
    fullLineMaskRef.current = fullLineMask;
    
    const skeleton = zhangSuenThinning(coreLineMask, width, height);
    skeletonRef.current = skeleton;
    junctionsRef.current = findJunctions(skeleton, width, height);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = canvasRef.current;
          if (!canvas) throw new Error("找不到畫布元素");
          
          const maxSize = 800;
          let width = img.width;
          let height = img.height;
          
          if (width > maxSize || height > maxSize) {
            const ratio = Math.min(maxSize / width, maxSize / height);
            width *= ratio;
            height *= ratio;
          }
          
          canvas.width = width;
          canvas.height = height;
          setDimensions({ width, height });
          setZoom(1);
          
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error("無法取得 Canvas 2D Context");
          
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          
          const imageData = ctx.getImageData(0, 0, width, height);
          originalImageDataRef.current = imageData;
          
          setIsProcessing(true);
          
          setTimeout(() => {
            // Pre-calculate background mask
            const bgMask = getBackgroundMask(imageData);
            setBackgroundMask(bgMask);
            
            // Pre-calculate line data for topology
            calculateLineData(imageData);
            
            setImageLoaded(true);
            setMask(null);
            setError(null);
            setIsProcessing(false);
          }, 10);
        } catch (err: any) {
          console.error(err);
          setError("載入圖片時發生錯誤：" + err.message);
          setIsProcessing(false);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
    
    // Reset file input value so the same file can be uploaded again
    e.target.value = '';
  };

  const [selectedSkeletonForRemoval, setSelectedSkeletonForRemoval] = useState<Uint8Array | null>(null);
  const lastPosRef = useRef<{x: number, y: number} | null>(null);

  const getCanvasCoordinates = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return null;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode === 'eraser') {
      const pos = getCanvasCoordinates(e);
      if (!pos) return;
      setIsDrawing(true);
      lastPosRef.current = pos;

      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.beginPath();
        ctx.fillStyle = 'white';
        ctx.arc(pos.x, pos.y, eraserSize / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode === 'eraser' && isDrawing && lastPosRef.current) {
      const pos = getCanvasCoordinates(e);
      if (!pos) return;
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.beginPath();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = eraserSize;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.moveTo(lastPosRef.current.x, lastPosRef.current.y);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
        lastPosRef.current = pos;
      }
    }
  };

  const handleMouseUpOrLeave = () => {
    if (mode === 'eraser' && isDrawing) {
      setIsDrawing(false);
      lastPosRef.current = null;
      
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        const newData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        originalImageDataRef.current = newData;
        
        setIsProcessing(true);
        setTimeout(() => {
          calculateLineData(newData);
          setIsProcessing(false);
        }, 10);
      }
    }
  };

  const handleCanvasClick = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode === 'eraser') return;
    if (!imageLoaded || isProcessing || !originalImageDataRef.current || !canvasRef.current) return;
    
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    
    const x = Math.floor((e.clientX - rect.left) * scaleX);
    const y = Math.floor((e.clientY - rect.top) * scaleY);
    
    setIsProcessing(true);
    setError(null);
    
    try {
      if (mode === 'region') {
        const newMask = floodFill(originalImageDataRef.current, x, y, 60);
        
        if (isMultiSelectMode && mask) {
          let combinedMask = new Uint8Array(newMask.length);
          let hasSelection = false;
          for (let i = 0; i < combinedMask.length; i++) {
            combinedMask[i] = mask[i] ^ newMask[i];
            if (combinedMask[i] === 1) hasSelection = true;
          }
          
          if (hasSelection) {
            setMask(combinedMask);
            const highlightedData = applyHighlight(originalImageDataRef.current, combinedMask, [255, 0, 0, 128]);
            const ctx = canvas.getContext('2d');
            ctx?.putImageData(highlightedData, 0, 0);
          } else {
            setMask(null);
            const ctx = canvas.getContext('2d');
            ctx?.putImageData(originalImageDataRef.current, 0, 0);
          }
        } else {
          setMask(newMask);
          const highlightedData = applyHighlight(originalImageDataRef.current, newMask, [255, 0, 0, 128]);
          const ctx = canvas.getContext('2d');
          ctx?.putImageData(highlightedData, 0, 0);
        }
      } else {
        // Line mode
        if (!skeletonRef.current || !junctionsRef.current) return;
        
        const selectedSkeleton = selectLineSegment(
          skeletonRef.current, 
          junctionsRef.current, 
          x, y, 
          canvas.width, canvas.height
        );
        
        let hasSelection = false;
        for (let i = 0; i < selectedSkeleton.length; i++) {
          if (selectedSkeleton[i]) {
            hasSelection = true;
            break;
          }
        }
        
        if (hasSelection) {
          let mergedSkeleton = selectedSkeleton;

          if (isMultiSelectMode && selectedSkeletonForRemoval) {
            mergedSkeleton = new Uint8Array(selectedSkeleton.length);
            let stillHasSelection = false;
            for (let i = 0; i < selectedSkeleton.length; i++) {
              mergedSkeleton[i] = selectedSkeletonForRemoval[i] ^ selectedSkeleton[i];
              if (mergedSkeleton[i] === 1) stillHasSelection = true;
            }
            
            if (!stillHasSelection) {
              setMask(null);
              setSelectedSkeletonForRemoval(null);
              const ctx = canvas.getContext('2d');
              ctx?.putImageData(originalImageDataRef.current, 0, 0);
              return;
            }
          }

          setSelectedSkeletonForRemoval(mergedSkeleton);
          const finalMask = getSmartLineMask(
            mergedSkeleton, 
            skeletonRef.current,
            fullLineMaskRef.current,
            canvas.width, canvas.height
          );
          setMask(finalMask);
          const highlightedData = applyHighlight(originalImageDataRef.current, finalMask, [255, 0, 0, 255]);
          const ctx = canvas.getContext('2d');
          ctx?.putImageData(highlightedData, 0, 0);
        } else {
          if (!isMultiSelectMode) {
            setMask(null);
            setSelectedSkeletonForRemoval(null);
            const ctx = canvas.getContext('2d');
            ctx?.putImageData(originalImageDataRef.current, 0, 0);
          }
        }
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || "處理圖片時發生錯誤。");
      const ctx = canvas.getContext('2d');
      ctx?.putImageData(originalImageDataRef.current, 0, 0);
      setMask(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRemove = () => {
    if (!mask || !originalImageDataRef.current || !canvasRef.current) return;
    
    setIsProcessing(true);
    
    setTimeout(() => {
      try {
        let removedData;
        if (mode === 'region' && backgroundMask) {
          removedData = applySmartRemoval(originalImageDataRef.current, mask, backgroundMask);
        } else if (mode === 'line' && selectedSkeletonForRemoval && skeletonRef.current) {
          removedData = applySmartLineRemoval(
            originalImageDataRef.current, 
            selectedSkeletonForRemoval, 
            skeletonRef.current,
            canvasRef.current.width,
            canvasRef.current.height
          );
        } else {
          removedData = applyRemoval(originalImageDataRef.current, mask);
        }
        
        originalImageDataRef.current = removedData;
        
        const ctx = canvasRef.current!.getContext('2d');
        ctx?.putImageData(removedData, 0, 0);
        
        setMask(null);
        setSelectedSkeletonForRemoval(null);
        
        // Recalculate topology data after removal
        calculateLineData(removedData);
      } catch (err: any) {
        console.error(err);
        setError("移除時發生錯誤：" + err.message);
      } finally {
        setIsProcessing(false);
      }
    }, 10);
  };

  const handleReset = () => {
    if (!originalImageDataRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    ctx?.putImageData(originalImageDataRef.current, 0, 0);
    setMask(null);
    setSelectedSkeletonForRemoval(null);
  };

  const handleSaveState = () => {
    if (!originalImageDataRef.current) return;
    savedImageDataRef.current = new ImageData(
      new Uint8ClampedArray(originalImageDataRef.current.data),
      originalImageDataRef.current.width,
      originalImageDataRef.current.height
    );
    setHasSavedState(true);
  };

  const handleLoadState = () => {
    if (!savedImageDataRef.current || !canvasRef.current) return;
    setIsProcessing(true);
    setTimeout(() => {
      const copiedData = new ImageData(
        new Uint8ClampedArray(savedImageDataRef.current!.data),
        savedImageDataRef.current!.width,
        savedImageDataRef.current!.height
      );
      originalImageDataRef.current = copiedData;
      
      const ctx = canvasRef.current!.getContext('2d');
      ctx?.putImageData(copiedData, 0, 0);
      
      setMask(null);
      setSelectedSkeletonForRemoval(null);
      
      calculateLineData(copiedData);
      setIsProcessing(false);
    }, 10);
  };

  const handleExport = () => {
    if (!originalImageDataRef.current) return;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = originalImageDataRef.current.width;
    tempCanvas.height = originalImageDataRef.current.height;
    const ctx = tempCanvas.getContext('2d');
    ctx?.putImageData(originalImageDataRef.current, 0, 0);
    
    const url = tempCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'edited-lineart.png';
    a.click();
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white font-sans selection:bg-[#00FF00] selection:text-black flex flex-col">
      <header className="border-b border-white/10 p-6 flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-2xl font-bold tracking-tight uppercase flex items-center gap-2">
            <Eraser className="text-[#00FF00]" />
            Inpaint<span className="text-white/50">PoC</span>
          </h1>
          <p className="text-sm text-white/50 mt-1">網頁原生分割與辨識</p>
        </div>
        
        {imageLoaded && (
          <div className="flex gap-2 bg-white/5 p-1 rounded-lg">
            <button 
              onClick={() => { setMode('region'); handleReset(); }}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-bold uppercase tracking-wider rounded-md transition-colors ${mode === 'region' ? 'bg-[#00FF00] text-black' : 'text-white/50 hover:text-white hover:bg-white/10'}`}
            >
              <MousePointer2 className="w-4 h-4" />
              區域模式
            </button>
            <button 
              onClick={() => { setMode('line'); handleReset(); }}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-bold uppercase tracking-wider rounded-md transition-colors ${mode === 'line' ? 'bg-[#00FF00] text-black' : 'text-white/50 hover:text-white hover:bg-white/10'}`}
            >
              <Scissors className="w-4 h-4" />
              線條模式
            </button>
            <button 
              onClick={() => { setMode('eraser'); handleReset(); }}
              className={`flex items-center gap-2 px-4 py-2 text-sm font-bold uppercase tracking-wider rounded-md transition-colors ${mode === 'eraser' ? 'bg-[#00FF00] text-black' : 'text-white/50 hover:text-white hover:bg-white/10'}`}
            >
              <Eraser className="w-4 h-4" />
              橡皮擦
            </button>
            {(mode === 'line' || mode === 'region') && (
              <>
                <div className="w-px h-6 bg-white/20 self-center mx-1" />
                <button
                  onClick={() => setIsMultiSelectMode(!isMultiSelectMode)}
                  className={`flex items-center gap-2 px-4 py-2 text-sm font-bold uppercase tracking-wider rounded-md transition-colors ${isMultiSelectMode ? 'bg-[#00FF00] text-black' : 'text-white/50 hover:text-white hover:bg-white/10'}`}
                  title={mode === 'line' ? "開啟後可連續點選多條線段" : "開啟後可連續點選多個區域"}
                >
                  <PlusSquare className="w-4 h-4" />
                  連續選取
                </button>
              </>
            )}
            {mode === 'eraser' && (
              <>
                <div className="w-px h-6 bg-white/20 self-center mx-1" />
                <div className="flex items-center gap-2">
                  {[
                    { label: '小', size: 5 },
                    { label: '中', size: 15 },
                    { label: '大', size: 30 }
                  ].map(b => (
                    <button
                      key={b.size}
                      onClick={() => setEraserSize(b.size)}
                      className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors ${eraserSize === b.size ? 'bg-[#00FF00] text-black' : 'bg-white/10 text-white hover:bg-white/20'}`}
                      title={`${b.label} (${b.size}px)`}
                    >
                      <div className="bg-current rounded-full" style={{ width: Math.max(4, b.size/2), height: Math.max(4, b.size/2) }} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        
        <div className="flex gap-4">
          <input 
            type="file" 
            ref={fileInputRef} 
            onChange={handleImageUpload} 
            accept="image/*" 
            className="hidden" 
          />
          <button 
            onClick={() => fileInputRef.current?.click()}
            className="bg-white text-black px-4 py-2 rounded-none font-semibold uppercase tracking-wider text-sm hover:bg-[#00FF00] transition-colors flex items-center gap-2"
          >
            <Upload size={16} />
            上傳線稿
          </button>
        </div>
      </header>

      <main className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        <div className="lg:col-span-2 border border-white/10 bg-[#141414] relative flex flex-col overflow-hidden min-h-[400px]">
          {imageLoaded && (
            <div className="absolute bottom-4 right-4 flex items-center gap-1 bg-[#111] border border-white/10 p-1 rounded-md shadow-lg z-10">
              <button onClick={() => setZoom(z => Math.max(0.5, z - 0.5))} className="p-2 hover:bg-white/10 text-white/70 hover:text-white rounded transition-colors" title="縮小">
                <ZoomOut size={18} />
              </button>
              <span className="text-xs font-mono w-12 text-center text-white/70">{Math.round(zoom * 100)}%</span>
              <button onClick={() => setZoom(z => Math.min(5, z + 0.5))} className="p-2 hover:bg-white/10 text-white/70 hover:text-white rounded transition-colors" title="放大">
                <ZoomIn size={18} />
              </button>
              <div className="w-px h-4 bg-white/20 mx-1" />
              <button onClick={() => setZoom(1)} className="p-2 hover:bg-white/10 text-white/70 hover:text-white rounded transition-colors" title="適合螢幕">
                <Maximize size={18} />
              </button>
            </div>
          )}
          
          <div className="flex-1 overflow-auto flex items-center justify-center p-4 relative">
            <canvas
              ref={canvasRef}
              onClick={handleCanvasClick}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUpOrLeave}
              onMouseLeave={handleMouseUpOrLeave}
              style={{
                width: dimensions.width ? `${dimensions.width * zoom}px` : 'auto',
                height: dimensions.height ? `${dimensions.height * zoom}px` : 'auto',
                maxWidth: zoom === 1 ? '100%' : 'none',
                maxHeight: zoom === 1 ? '100%' : 'none',
              }}
              className={`object-contain cursor-crosshair ${isProcessing ? 'opacity-50 pointer-events-none' : ''} ${!imageLoaded ? 'hidden' : ''}`}
            />
            
            {!imageLoaded && (
              <div className="text-center text-white/30 flex flex-col items-center gap-4 absolute">
                <ImageIcon size={48} strokeWidth={1} />
                <p className="uppercase tracking-widest text-sm">尚未載入圖片</p>
              </div>
            )}
            
            {isProcessing && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-sm z-20">
                <div className="flex flex-col items-center gap-4">
                  <Loader2 size={32} className="animate-spin text-[#00FF00]" />
                  <p className="uppercase tracking-widest text-sm text-[#00FF00]">處理中...</p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="border-l border-white/10 pl-6 flex flex-col gap-8 overflow-y-auto">
          <section>
            <h2 className="text-xs uppercase tracking-widest text-white/50 mb-4">操作說明</h2>
            <ul className="space-y-3 text-sm text-white/80">
              <li className="flex gap-3">
                <span className="text-[#00FF00]">01</span>
                上傳一張清晰的線稿圖片。
              </li>
              <li className="flex gap-3">
                <span className="text-[#00FF00]">02</span>
                切換上方模式：「區域模式」選取封閉區塊，「線條模式」選取單一線段。
              </li>
              <li className="flex gap-3">
                <span className="text-[#00FF00]">03</span>
                點擊畫布進行選取，然後點擊「移除部位」。
              </li>
            </ul>
          </section>

          <div className="h-px bg-white/10 w-full shrink-0" />

          <section className="flex-1">
            <h2 className="text-xs uppercase tracking-widest text-white/50 mb-4">選取狀態</h2>
            
            {error ? (
              <div className="bg-red-500/10 border border-red-500/50 text-red-400 p-4 text-sm">
                {error}
              </div>
            ) : mask ? (
              <div className="bg-[#00FF00]/10 border border-[#00FF00]/30 p-6 flex flex-col items-center justify-center gap-2 text-center">
                <span className="text-xs uppercase tracking-widest text-[#00FF00]">狀態</span>
                <span className="text-xl font-bold uppercase tracking-tight text-white">
                  已選取{mode === 'line' ? '線段' : '區域'}
                </span>
              </div>
            ) : (
              <div className="border border-white/10 border-dashed p-6 flex items-center justify-center text-white/30 text-sm uppercase tracking-widest text-center h-32">
                等待選取...
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3 shrink-0">
            <button
              onClick={handleRemove}
              disabled={!mask || isProcessing}
              className="w-full bg-[#00FF00] text-black py-4 font-bold uppercase tracking-widest disabled:opacity-20 disabled:cursor-not-allowed hover:bg-white transition-colors flex items-center justify-center gap-2"
            >
              <Trash2 size={18} />
              移除部位
            </button>
            
            <button
              onClick={handleReset}
              disabled={!mask || isProcessing}
              className="w-full border border-white/20 text-white py-3 font-semibold uppercase tracking-widest text-sm disabled:opacity-20 disabled:cursor-not-allowed hover:bg-white/10 transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCcw size={16} />
              取消選取
            </button>

            <div className="h-px bg-white/10 w-full my-2" />

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleSaveState}
                disabled={!imageLoaded || isProcessing}
                className="w-full bg-white/10 text-white py-3 font-semibold uppercase tracking-widest text-xs disabled:opacity-20 disabled:cursor-not-allowed hover:bg-white/20 transition-colors flex items-center justify-center gap-2 rounded"
              >
                <Save size={14} />
                暫存狀態
              </button>
              <button
                onClick={handleLoadState}
                disabled={!hasSavedState || isProcessing}
                className="w-full bg-white/10 text-white py-3 font-semibold uppercase tracking-widest text-xs disabled:opacity-20 disabled:cursor-not-allowed hover:bg-white/20 transition-colors flex items-center justify-center gap-2 rounded"
              >
                <History size={14} />
                讀取暫存
              </button>
            </div>

            <button
              onClick={handleExport}
              disabled={!imageLoaded || isProcessing}
              className="w-full border border-white/20 text-white py-3 font-semibold uppercase tracking-widest text-sm disabled:opacity-20 disabled:cursor-not-allowed hover:bg-white/10 transition-colors flex items-center justify-center gap-2"
            >
              <Download size={16} />
              下載圖片
            </button>
          </section>
        </div>
      </main>

    </div>
  );
}
