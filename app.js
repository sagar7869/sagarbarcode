const WEBAPP_URL = "https://script.google.com/macros/s/AKfycbybuMNHEyOEtOzLICttGMC_aVj6gO3pfeCQ4Tj9KJF1TFfmp71TqzJXgGcsG5wS2w48/exec";

document.addEventListener("DOMContentLoaded", () => {
    let barcodeData = JSON.parse(localStorage.getItem("barcodeData") || "[]");
    let qrDataList = JSON.parse(localStorage.getItem("qrDataList") || "[]");
    let batchData = JSON.parse(localStorage.getItem("batchData") || "[]");
    let isBatchScanning = false;
    let audioCtx = null;
    
    let nativeVideoStream = null;
    let videoTrack = null;
    let detectionInterval = null;
    let isFlashOn = false;

    const nativeScannerPlugin = window.Capacitor && window.Capacitor.Plugins
        ? window.Capacitor.Plugins.NativeScanner
        : null;
    let nativeScannerListener = null;
    let nativeScanMode = null;
    let nativeZoomMax = 3;

    async function startNativeScanner(mode, onDetected) {
        if (!nativeScannerPlugin) return false;
        try {
            const reader = document.getElementById(mode === "qr" ? "qr-reader" : mode === "batch" ? "batch-reader" : "reader");
            if (reader) { reader.style.display = "none"; reader.innerHTML = ""; }
            scannerOverlay.classList.remove("hidden");
            document.documentElement.classList.add("native-scanning");
            document.body.classList.add("native-scanning");
            const zoomSlider = document.getElementById("zoomSlider");
            zoomSlider.min = "1";
            zoomSlider.max = "3";
            zoomSlider.step = "0.1";
            zoomSlider.value = "1";
            nativeZoomMax = 3;
            isFlashOn = false;
            updateFlashUI();
            nativeScanMode = mode;
            nativeScannerListener = await nativeScannerPlugin.addListener("barcodeDetected", event => {
                if (event && event.value) onDetected(event.value);
            });
            const cameraInfo = await nativeScannerPlugin.start({ mode });
            if (cameraInfo && Number(cameraInfo.zoomMax) > 1) {
                nativeZoomMax = Number(cameraInfo.zoomMax);
                zoomSlider.max = String(nativeZoomMax);
                zoomSlider.min = String(Number(cameraInfo.zoomMin) || 1);
                zoomSlider.value = zoomSlider.min;
            }
            return true;
        } catch (error) {
            document.documentElement.classList.remove("native-scanning");
            document.body.classList.remove("native-scanning");
        document.documentElement.classList.remove("native-scanning");
            nativeScanMode = null;
            if (nativeScannerListener) { await nativeScannerListener.remove(); nativeScannerListener = null; }
            alert("Native camera start error: " + (error.message || error));
            // Do not silently switch an installed APK to the WebView camera.
            return true;
        }
    }

    // --- Tab Switching ---
    const tabs = document.querySelectorAll(".tabBtn");
    const sections = document.querySelectorAll(".tabSection");
    
    tabs.forEach(tab => {
        tab.onclick = async () => {
            const target = tab.getAttribute("data-tab");
            sections.forEach(s => s.style.display = "none");
            tabs.forEach(t => t.classList.remove("activeTab"));
            document.getElementById(target).style.display = "block";
            tab.classList.add("activeTab");
            
            await stopAllScanners();
        };
    });

    function playBeep() {
        try {
            if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain); gain.connect(audioCtx.destination);
            osc.start(); osc.stop(audioCtx.currentTime + 0.1);
        } catch (e) { console.log(e); }
    }

    const scannerOverlay = document.getElementById("scannerOverlay");

    function openOverlay(camElementId) {
        const camElem = document.getElementById(camElementId);
        camElem.style.display = "block";
        camElem.classList.add("full-view");
        camElem.innerHTML = '<video id="camVideo" autoplay playsinline></video>';

        scannerOverlay.classList.remove("hidden");
        document.getElementById("zoomSlider").min = "1";
        document.getElementById("zoomSlider").max = "3";
        document.getElementById("zoomSlider").value = "1";
        isFlashOn = false;
        updateFlashUI();
        
        return document.getElementById("camVideo");
    }

    async function closeOverlay() {
        scannerOverlay.classList.add("hidden");
        await stopAllScanners();
    }

    // Android hardware Back closes the active scanner instead of leaving the app.
    document.addEventListener("nativeScannerBack", async () => {
        if (nativeScanMode || (scannerOverlay && !scannerOverlay.classList.contains("hidden"))) {
            await closeOverlay();
        }
    });

    async function stopAllScanners() {
        if (detectionInterval) {
            clearInterval(detectionInterval);
            detectionInterval = null;
        }
        if (nativeScanMode && nativeScannerPlugin) {
            try { await nativeScannerPlugin.stop(); } catch (e) { console.log("Native camera stop", e); }
        }
        nativeScanMode = null;
        document.body.classList.remove("native-scanning");
        document.documentElement.classList.remove("native-scanning");
        if (nativeScannerListener) {
            try { await nativeScannerListener.remove(); } catch (e) {}
            nativeScannerListener = null;
        }
        if (nativeVideoStream) {
            nativeVideoStream.getTracks().forEach(t => t.stop());
            nativeVideoStream = null;
            videoTrack = null;
        }
        
        const reader = document.getElementById("reader");
        const qrReader = document.getElementById("qr-reader");
        const batchReader = document.getElementById("batch-reader");
        if(reader) { reader.style.display = "none"; reader.innerHTML = ""; reader.classList.remove("full-view"); }
        if(qrReader) { qrReader.style.display = "none"; qrReader.innerHTML = ""; qrReader.classList.remove("full-view"); }
        if(batchReader) { batchReader.style.display = "none"; batchReader.innerHTML = ""; batchReader.classList.remove("full-view"); }
        isBatchScanning = false;
        updateBatchScanButton();
    }

    function updateFlashUI() {
        const flashBtn = document.getElementById("flashToggleBtn");
        const flashText = document.getElementById("flashText");
        if (isFlashOn) {
            flashBtn.classList.add("active-flash");
            flashText.innerText = "Flash ON";
        } else {
            flashBtn.classList.remove("active-flash");
            flashText.innerText = "Flashlight";
        }
    }

    const closeBtn = document.getElementById("closeScannerBtn");
    if (closeBtn) {
        closeBtn.onclick = async () => {
            await closeOverlay();
        };
    }

    const zoomSlider = document.getElementById("zoomSlider");
    if (zoomSlider) {
        zoomSlider.addEventListener("input", async (e) => {
            let zoomVal = parseFloat(e.target.value);
            if (nativeScanMode && nativeScannerPlugin) {
                try { await nativeScannerPlugin.setZoom({ ratio: zoomVal }); }
                catch (err) { console.log("Native zoom not supported", err); }
            } else if (videoTrack) {
                try { await videoTrack.applyConstraints({ advanced: [{ zoom: zoomVal }] }); }
                catch (err) { console.log("Zoom not supported", err); }
            }
        });
    }

    const flashToggleBtn = document.getElementById("flashToggleBtn");
    if (flashToggleBtn) {
        flashToggleBtn.onclick = async () => {
            if (!videoTrack && !(nativeScanMode && nativeScannerPlugin)) return;
            isFlashOn = !isFlashOn;
            try {
                if (nativeScanMode && nativeScannerPlugin) await nativeScannerPlugin.setTorch({ enabled: isFlashOn });
                else await videoTrack.applyConstraints({ advanced: [{ torch: isFlashOn }] });
                updateFlashUI();
            } catch (e) {
                isFlashOn = false;
                updateFlashUI();
                alert("Flashlight not supported on this device's camera.");
            }
        };
    }

    // ==========================================
    // 1. BARCODE SCANNER LOGIC (Safe & Working)
    // ==========================================
    const entryFields = document.getElementById("entryFields");
    const startScanBtn = document.getElementById("startScan");

    if (startScanBtn) {
        startScanBtn.onclick = async () => {
            const nativeStarted = await startNativeScanner("barcode", async scannedVal => {
                const isAlreadyExist = barcodeData.some(item => item.module.trim() === scannedVal);
                playBeep();
                await closeOverlay();
                if (isAlreadyExist) {
                    alert(`⚠️ Duplicate Warning! Barcode "${scannedVal}" pehle se table mein maujood hai.`);
                    return;
                }
                entryFields.style.display = "block";
                document.getElementById("barcode").value = scannedVal;
                document.getElementById("datetime").value = new Date().toLocaleString("en-GB");
            });
            if (nativeStarted) return;
            const videoElem = openOverlay("reader");

            try {
                nativeVideoStream = await navigator.mediaDevices.getUserMedia({
                    video: { 
                        facingMode: "environment", 
                        width: { ideal: 1920 }, 
                        height: { ideal: 1080 } 
                    }
                });
                videoElem.srcObject = nativeVideoStream;
                videoTrack = nativeVideoStream.getVideoTracks()[0];

                let barcodeDetector = null;
                if ('BarcodeDetector' in window) {
                    try {
                        barcodeDetector = new BarcodeDetector({ formats: ['code_128', 'code_39', 'ean_13'] });
                    } catch (e) { barcodeDetector = null; }
                }

                detectionInterval = setInterval(async () => {
                    if (!videoElem || videoElem.readyState < 2) return;

                    let scannedVal = "";
                    if (barcodeDetector) {
                        try {
                            const barcodes = await barcodeDetector.detect(videoElem);
                            if (barcodes.length > 0 && barcodes[0].rawValue) {
                                scannedVal = barcodes[0].rawValue.trim();
                            }
                        } catch (err) {}
                    }

                    if (scannedVal !== "") {
                        // DUPLICATE CHECK
                        let isAlreadyExist = barcodeData.some(item => item.module.trim() === scannedVal);
                        
                        playBeep();
                        await closeOverlay();

                        if (isAlreadyExist) {
                            alert(`⚠️ Duplicate Warning! Barcode "${scannedVal}" pehle se table mein maujood hai.`);
                            return;
                        }
                        
                        entryFields.style.display = "block";
                        document.getElementById("barcode").value = scannedVal;
                        document.getElementById("datetime").value = new Date().toLocaleString('en-GB');
                    }
                }, 200);

            } catch (err) {
                alert("Barcode Camera Error: " + err.message);
                await closeOverlay();
            }
        };
    }

    // ==========================================
    // 2. QR CODE SCANNER LOGIC 
    // ==========================================
    const startQRBtn = document.getElementById("startQR");
    if (startQRBtn) {
        startQRBtn.onclick = async () => {
            const nativeStarted = await startNativeScanner("qr", async code => {
                playBeep();
                await closeOverlay();
                document.getElementById("qrField").value = code;
                qrDataList = [{ data: code, time: new Date().toLocaleString("en-GB") }];
                localStorage.setItem("qrDataList", JSON.stringify(qrDataList));
                alert("QR Scanned Successfully!");
            });
            if (nativeStarted) return;
            const videoElem = openOverlay("qr-reader");

            try {
                nativeVideoStream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }
                });
                videoElem.srcObject = nativeVideoStream;
                videoTrack = nativeVideoStream.getVideoTracks()[0];

                let barcodeDetector = null;
                if ('BarcodeDetector' in window) {
                    try {
                        barcodeDetector = new BarcodeDetector({ formats: ['qr_code'] });
                    } catch (e) { barcodeDetector = null; }
                }

                detectionInterval = setInterval(async () => {
                    if (!videoElem || videoElem.readyState < 2) return;
                    let code = "";

                    if (barcodeDetector) {
                        try {
                            const barcodes = await barcodeDetector.detect(videoElem);
                            if (barcodes.length > 0 && barcodes[0].rawValue) {
                                code = barcodes[0].rawValue.trim();
                            }
                        } catch (err) {}
                    }

                    if (code !== "") {
                        playBeep();
                        await closeOverlay();
                        
                        document.getElementById("qrField").value = code;
                        qrDataList = [];
                        qrDataList.push({ data: code, time: new Date().toLocaleString('en-GB') });
                        localStorage.setItem("qrDataList", JSON.stringify(qrDataList));
                        alert("QR Scanned Successfully!");
                    }
                }, 200);

            } catch (err) {
                alert("QR Camera Error: " + err.message);
                await closeOverlay();
            }
        };
    }


    // ==========================================
    // 2.5. BATCH BARCODE SCANNER (Independent)
    // ==========================================
    const startBatchScanBtn = document.getElementById("startBatchScan");
    const batchMessage = document.getElementById("batchScanMessage");

    function updateBatchScanButton() {
        if (!startBatchScanBtn) return;
        startBatchScanBtn.innerText = isBatchScanning ? "Stop Scan" : "Start Scan";
        startBatchScanBtn.classList.toggle("batch-stop-btn", isBatchScanning);
        if (batchMessage) batchMessage.innerText = isBatchScanning ? "Scanning continuously..." : "Ready to scan";
    }

    function updateBatchTable() {
        const table = document.getElementById("batchTable");
        if (!table) return;
        table.innerHTML = "";
        const header = table.insertRow();
        ["Serial Number", "Date & Time", "Status"].forEach(label => {
            const th = document.createElement("th");
            th.textContent = label;
            header.appendChild(th);
        });
        batchData.forEach(item => {
            const row = table.insertRow();
            const serialCell = row.insertCell();
            serialCell.textContent = item.module;
            const timeCell = row.insertCell();
            timeCell.textContent = item.datetime || "";
            const statusCell = row.insertCell();
            statusCell.textContent = item.synced ? "Synced" : "Pending";
            statusCell.style.color = item.synced ? "green" : "red";
            statusCell.style.fontWeight = "bold";
        });
        const count = document.getElementById("batchTotalCount");
        if (count) count.innerText = batchData.length;
    }

    if (startBatchScanBtn) {
        startBatchScanBtn.onclick = async () => {
            if (isBatchScanning) {
                await closeOverlay();
                return;
            }

            const seenSerials = new Set(batchData.map(item => String(item.module || "").trim()));
            const nativeStarted = await startNativeScanner("batch", serial => {
                if (seenSerials.has(serial)) return;
                seenSerials.add(serial);
                batchData.push({ module: serial, image: "", remark: "", datetime: new Date().toLocaleString("en-GB"), synced: false });
                localStorage.setItem("batchData", JSON.stringify(batchData));
                updateBatchTable();
                playBeep();
                if (batchMessage) batchMessage.innerText = "Added: " + serial;
            });
            if (nativeStarted) {
                isBatchScanning = true;
                updateBatchScanButton();
                return;
            }
            const videoElem = openOverlay("batch-reader");
            try {
                nativeVideoStream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }
                });
                videoElem.srcObject = nativeVideoStream;
                videoTrack = nativeVideoStream.getVideoTracks()[0];
                await videoElem.play();

                let barcodeDetector = null;
                if ("BarcodeDetector" in window) {
                    try {
                        const supportedFormats = await BarcodeDetector.getSupportedFormats();
                        const batchFormats = ["code_128", "code_39", "ean_13"].filter(format => supportedFormats.includes(format));
                        if (batchFormats.length) {
                            barcodeDetector = new BarcodeDetector({ formats: batchFormats });
                        }
                    } catch (e) {
                        console.log("Batch BarcodeDetector setup error", e);
                    }
                }
                if (!barcodeDetector) {
                    await closeOverlay();
                    alert("Is browser mein supported barcode format nahi mila. Chrome update karke dobara try karein.");
                    return;
                }

                isBatchScanning = true;
                updateBatchScanButton();
                const seenSerials = new Set(batchData.map(item => String(item.module || "").trim()));
                let detectionRunning = false;

                detectionInterval = setInterval(async () => {
                    if (detectionRunning || !videoElem || videoElem.readyState < 2) return;
                    detectionRunning = true;
                    try {
                        const detected = await barcodeDetector.detect(videoElem);
                        const serial = detected.length && detected[0].rawValue
                            ? detected[0].rawValue.trim()
                            : "";
                        if (serial && !seenSerials.has(serial)) {
                            seenSerials.add(serial);
                            batchData.push({
                                module: serial,
                                image: "",
                                remark: "",
                                datetime: new Date().toLocaleString("en-GB"),
                                synced: false
                            });
                            localStorage.setItem("batchData", JSON.stringify(batchData));
                            updateBatchTable();
                            playBeep();
                            if (batchMessage) batchMessage.innerText = "Added: " + serial;
                        }
                    } catch (err) {
                        console.log("Batch detection error", err);
                    } finally {
                        detectionRunning = false;
                    }
                }, 250);
            } catch (err) {
                await closeOverlay();
                alert("Batch Scanner Camera Error: " + err.message);
            }
        };
    }

    updateBatchTable();
    updateBatchScanButton();

    function batchCsvCell(value) {
        return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
    }

    async function syncBatchToSheet(fileName = "") {
        const records = fileName
            ? batchData.map(item => ({ ...item, fileName }))
            : batchData.filter(item => !item.synced);
        if (!records.length) return true;

        const button = document.getElementById("syncBatchBtn");
        if (button) { button.innerText = "Syncing..."; button.disabled = true; }
        try {
            await fetch(WEBAPP_URL, {
                method: "POST",
                mode: "no-cors",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(records)
            });
            batchData.forEach(item => item.synced = true);
            localStorage.setItem("batchData", JSON.stringify(batchData));
            updateBatchTable();
            return true;
        } catch (error) {
            throw new Error("Google Sheet sync failed: " + error.message);
        } finally {
            if (button) { button.innerText = "Update Google Sheet"; button.disabled = false; }
        }
    }

    const copyBatchBtn = document.getElementById("copyBatchBtn");
    if (copyBatchBtn) copyBatchBtn.onclick = async () => {
        if (!batchData.length) return alert("No batch data to copy!");
        try {
            await syncBatchToSheet();
            let text = "Serial Number\tDate & Time\tStatus\n";
            batchData.forEach(item => {
                text += item.module + "\t" + (item.datetime || "") + "\t" + (item.synced ? "Synced" : "Pending") + "\n";
            });
            await navigator.clipboard.writeText(text);
            alert("Google Sheet updated and batch table copied!");
        } catch (error) {
            alert("Copy / Sheet update failed: " + error.message);
        }
    };

    const exportBatchBtn = document.getElementById("exportBatchBtn");
    if (exportBatchBtn) exportBatchBtn.onclick = async () => {
        if (!batchData.length) return alert("No batch data to export!");
        const fileName = await showFileNamePopup("SagarBarcode_Batch");
        if (!fileName) return;
        try {
            await syncBatchToSheet(fileName);
            const rows = [["Serial Number", "Date & Time"]];
            batchData.forEach(item => rows.push([item.module, item.datetime || ""]));
            await exportExcelFile(rows, fileName);
            alert("Google Sheet updated and Batch " + getExportFormatLabel() + " file exported!");
        } catch (error) { alert("Batch export / Sheet update failed: " + error.message); }
    };

    const shareBatchBtn = document.getElementById("shareBatchWaBtn");
    if (shareBatchBtn) shareBatchBtn.onclick = async () => {
        if (!batchData.length) return alert("Share karne ke liye koi batch data nahi hai!");
        const fileName = await showFileNamePopup("SagarBarcode_Batch");
        if (!fileName) return;
        const rows = [["Serial Number", "Date & Time"]];
        batchData.forEach(item => rows.push([item.module, item.datetime || ""]));
        // Open the file share sheet from the user's click before awaiting the sheet sync.
        const shareTask = exportExcelFile(rows, fileName, true, "SagarBarcode Batch Data", "Batch scanned barcode serial numbers.");
        const syncTask = syncBatchToSheet(fileName);
        const [shareResult, syncResult] = await Promise.allSettled([shareTask, syncTask]);
        if (shareResult.status === "rejected" && shareResult.reason?.name !== "AbortError") {
            alert("Batch CSV share failed: " + (shareResult.reason?.message || shareResult.reason));
        }
        if (syncResult.status === "rejected") {
            alert("Batch CSV sharing/download is separate, but Google Sheet update failed: " + (syncResult.reason?.message || syncResult.reason));
        }
    };

    const syncBatchBtn = document.getElementById("syncBatchBtn");
    if (syncBatchBtn) syncBatchBtn.onclick = async () => {
        if (!batchData.length) return alert("No batch data to sync!");
        try {
            await syncBatchToSheet();
            alert("Batch data Google Sheet mein update ho gaya!");
        } catch (error) {
            alert("Batch sync error: " + error.message);
        }
    };

    const clearBatchBtn = document.getElementById("clearBatchBtn");
    if (clearBatchBtn) clearBatchBtn.onclick = async () => {
        if (!batchData.length) return alert("Pehle se hi Batch table empty hai!");
        if (!confirm("Kya aap poora Batch Scan data clear karna chahte hain?")) return;
        if (isBatchScanning) await closeOverlay();
        batchData = [];
        localStorage.removeItem("batchData");
        updateBatchTable();
        alert("Batch Scan data successfully clear ho gaya!");
    };

    // ==========================================
    // 3. TABLE UPDATE & SUBMIT LOGIC 
    // ==========================================
    function updateTable() {
        const table = document.getElementById("table");
        if (!table) return;
        table.innerHTML = "<tr><th>Serial</th><th>Photo</th><th>Remark</th><th>Status</th><th>Delete</th></tr>";
        barcodeData.forEach((e, i) => {
            const row = table.insertRow(-1);
            row.innerHTML = `<td>${e.module}</td><td>${e.image}</td><td>${e.remark}</td><td style="color:${e.synced ? 'green' : 'red'}; font-weight:bold;">${e.synced ? 'Synced' : 'Pending'}</td><td><button onclick="deleteRow(${i})" style="background:red; color:white; width:auto; padding:2px 8px;">X</button></td>`;
        });
        const totalCountElem = document.getElementById("totalCount");
        if (totalCountElem) totalCountElem.innerText = barcodeData.length;
    }

    // Retry rescans the serial number while preserving photo/remark fields.
    const retryBtn = document.getElementById("retryBtn");
    if (retryBtn) {
        retryBtn.onclick = async () => {
            document.getElementById("barcode").value = "";
            entryFields.style.display = "none";
            await closeOverlay();
            startScanBtn.click();
        };
    }

    const submitBtn = document.getElementById("submitBtn");
    if (submitBtn) {
        submitBtn.onclick = () => {
            const moduleVal = document.getElementById("barcode").value.trim();
            if (!moduleVal) return alert("Pehle Scan karein!");

            if (barcodeData.some(item => item.module.trim() === moduleVal)) {
                alert("⚠️ Yeh Barcode pehle se table mein available hai!");
                return;
            }

            const entry = {
                module: moduleVal,
                image: document.getElementById("photo").value,
                remark: document.getElementById("remark").value,
                datetime: document.getElementById("datetime").value,
                synced: false
            };
            
            barcodeData.push(entry);
            localStorage.setItem("barcodeData", JSON.stringify(barcodeData));
            updateTable();
            
            document.getElementById("barcode").value = "";
            document.getElementById("photo").value = "";
            document.getElementById("remark").value = "";
            entryFields.style.display = "none";
        };
    }

    window.deleteRow = (i) => {
        if (confirm("Delete this entry?")) {
            barcodeData.splice(i, 1);
            localStorage.setItem("barcodeData", JSON.stringify(barcodeData));
            updateTable();
        }
    };

    updateTable();

    // ==========================================
    // 3.1 CLEAR ALL BUTTONS
    // ==========================================
    const clearAllBtn = document.getElementById("clearAllBtn");
    if (clearAllBtn) {
        clearAllBtn.onclick = () => {
            if (barcodeData.length === 0) return alert("Pehle se hi table empty hai!");
            if (confirm("Kya aap poora Barcode Table aur Local Storage clear karna chahte hain?")) {
                barcodeData = [];
                localStorage.removeItem("barcodeData");
                updateTable();
                alert("Barcode data successfully clear ho gaya!");
            }
        };
    }

    const clearQRBtn = document.getElementById("clearQRBtn");
    if (clearQRBtn) {
        clearQRBtn.onclick = () => {
            if (qrDataList.length === 0 && !document.getElementById("qrField").value) {
                return alert("Pehle se hi QR data empty hai!");
            }
            if (confirm("Kya aap QR Code Data aur Local Storage clear karna chahte hain?")) {
                qrDataList = [];
                localStorage.removeItem("qrDataList");
                const qrField = document.getElementById("qrField");
                if (qrField) qrField.value = "";
                alert("QR data successfully clear ho gaya!");
            }
        };
    }

    function showFileNamePopup(defaultName) {
        return new Promise(resolve => {
            if (!document.getElementById("barcode-file-popup-style")) {
                const style = document.createElement("style");
                style.id = "barcode-file-popup-style";
                style.textContent = ".barcode-name-backdrop{position:fixed;inset:0;background:rgba(15,23,42,.58);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box}.barcode-name-dialog{width:100%;max-width:360px;background:#fff;border-radius:18px;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.25);text-align:left;font-family:Segoe UI,Arial,sans-serif}.barcode-name-dialog h3{margin:0 0 7px;color:#172033;font-size:20px}.barcode-name-dialog p{margin:0 0 18px;color:#64748b;font-size:13px}.barcode-name-dialog input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px}.barcode-name-actions{display:flex;gap:10px;margin-top:18px}.barcode-name-actions button{margin:0;padding:11px;border-radius:10px}.barcode-name-cancel{background:#eef2f7;color:#334155}.barcode-name-confirm{background:#673ab7;color:#fff}";
                document.head.appendChild(style);
            }
            const backdrop = document.createElement("div"); backdrop.className = "barcode-name-backdrop";
            const dialog = document.createElement("div"); dialog.className = "barcode-name-dialog";
            const heading = document.createElement("h3"); heading.textContent = "Name your Excel file";
            const description = document.createElement("p"); description.textContent = "Choose a clear name for your Excel report.";
            const input = document.createElement("input"); input.type = "text"; input.value = defaultName; input.maxLength = 80; input.autocomplete = "off";
            const actions = document.createElement("div"); actions.className = "barcode-name-actions";
            const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "barcode-name-cancel"; cancel.textContent = "Cancel";
            const confirm = document.createElement("button"); confirm.type = "button"; confirm.className = "barcode-name-confirm"; confirm.textContent = "Continue";
            actions.append(cancel, confirm); dialog.append(heading, description, input, actions); backdrop.appendChild(dialog); document.body.appendChild(backdrop);
            const finish = value => { backdrop.remove(); resolve(value); };
            cancel.onclick = () => finish(null);
            backdrop.onclick = e => { if (e.target === backdrop) finish(null); };
            confirm.onclick = () => { const clean = input.value.trim().replace(/[\\/:*?"<>|]/g, "-").replace(/\.(csv|xlsx)$/i, "").trim(); if (!clean) { input.focus(); return; } finish(clean); };
            input.addEventListener("keydown", e => { if (e.key === "Enter") confirm.click(); if (e.key === "Escape") finish(null); });
            input.focus(); input.select();
        });
    }

    async function downloadBarcodeCSV(csv, fileName) {
        const nativeCsvPlugin = window.Capacitor && window.Capacitor.isNativePlatform &&
            window.Capacitor.isNativePlatform() && window.Capacitor.Plugins
            ? window.Capacitor.Plugins.CsvFile : null;
        if (nativeCsvPlugin && nativeCsvPlugin.saveCsv) {
            await nativeCsvPlugin.saveCsv({ fileName, content: csv });
            return;
        }
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName + ".csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
    }

    async function shareCSVFile(csv, fileName, title, message) {
        const nativeCsvPlugin = window.Capacitor && window.Capacitor.isNativePlatform &&
            window.Capacitor.isNativePlatform() && window.Capacitor.Plugins
            ? window.Capacitor.Plugins.CsvFile : null;
        if (nativeCsvPlugin && nativeCsvPlugin.shareCsv) {
            await nativeCsvPlugin.shareCsv({ fileName, content: csv, title, text: message });
            return;
        }
        const file = new File([csv], fileName + ".csv", { type: "text/csv;charset=utf-8" });
        // Do not use canShare() as a hard blocker: some browsers report false for CSV
        // even though navigator.share() can still open the native share sheet.
        if (typeof navigator.share === "function") {
            try {
                // Keep this call immediate after filename confirmation; do not await sync first.
                await navigator.share({ files: [file], title, text: message });
                return;
            } catch (error) {
                if (error && error.name === "AbortError") throw error;
                await downloadBarcodeCSV(csv, fileName);
                alert("Is browser ne CSV file sharing support nahi ki. CSV download ho gayi hai; WhatsApp mein attach kar dein.");
                return;
            }
        }
        // Browsers without Web Share file support cannot attach files to WhatsApp via wa.me.
        await downloadBarcodeCSV(csv, fileName);
        window.open("https://wa.me/?text=" + encodeURIComponent(message + "\\nCSV file downloaded. Please attach it in WhatsApp."), "_blank");
    }

    function isNativeBarcodeApp() {
        return !!(window.Capacitor && window.Capacitor.isNativePlatform &&
            window.Capacitor.isNativePlatform() && window.Capacitor.Plugins);
    }

    function rowsToCSV(rows) {
        // RFC 4180 CSV: one record per line, one field per column, and no BOM
        // (some WhatsApp/spreadsheet previews display the BOM as the visible text ï»¿).
        return rows.map(row => row.map(value => {
            const cell = value == null ? "" : String(value);
            return '"' + cell.replace(/"/g, '""') + '"';
        }).join(",")).join("\r\n");
    }

    function getExportFormatLabel() {
        return isNativeBarcodeApp() ? "Excel" : "CSV";
    }

    // Build a real XLSX workbook so Excel column widths can be stored and auto-sized.
    function buildExcelBase64(rows) {
        const worksheet = XLSX.utils.aoa_to_sheet(rows);
        const columnCount = Math.max(0, ...rows.map(row => row.length));
        worksheet["!cols"] = Array.from({ length: columnCount }, (_, col) => {
            const maxLength = rows.reduce((max, row) => {
                const value = row[col] == null ? "" : String(row[col]);
                return Math.max(max, value.length);
            }, 0);
            return { wch: Math.min(Math.max(maxLength + 2, 12), 48) };
        });
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Scan Data");
        return XLSX.write(workbook, { bookType: "xlsx", type: "base64" });
    }

    async function exportExcelFile(rows, fileName, share = false, title = "SagarBarcode Data", message = "Scanned data file.") {
        const nativePlugin = isNativeBarcodeApp() ? window.Capacitor.Plugins.CsvFile : null;

        // Native APK keeps XLSX export and Android download notifications.
        if (nativePlugin) {
            const contentBase64 = buildExcelBase64(rows);
            if (share && nativePlugin.shareXlsx) {
                await nativePlugin.shareXlsx({ fileName, contentBase64, title, text: message });
                return;
            }
            if (!share && nativePlugin.saveXlsx) {
                await nativePlugin.saveXlsx({ fileName, contentBase64 });
                if (nativePlugin.requestNotificationPermission) {
                    await nativePlugin.requestNotificationPermission();
                }
                return;
            }
        }

        // Website and installed PWA use the original CSV format for download and sharing.
        const csv = rowsToCSV(rows);
        if (share) {
            await shareCSVFile(csv, fileName, title, message);
        } else {
            await downloadBarcodeCSV(csv, fileName);
        }
    }

    // ==========================================
    // 4. COPY & EXPORT CSV (Barcode) 
    // ==========================================
    const copyBtn = document.getElementById("copyBtn");
    if (copyBtn) {
        copyBtn.onclick = async () => {
            if (barcodeData.length === 0) return alert("No data to copy!");
            try {
                await syncBarcodeToSheet();
                let text = "Serial\tPhoto\tRemark\tDate & Time\tStatus\n";
                barcodeData.forEach(e => { text += e.module + "\t" + e.image + "\t" + e.remark + "\t" + e.datetime + "\t" + (e.synced ? "Synced" : "Pending") + "\n"; });
                await navigator.clipboard.writeText(text);
                alert("Google Sheet updated and data copied!");
            } catch (err) { alert("Copy / Sheet update failed: " + err.message); }
        };
    }

    const exportBtn = document.getElementById("exportBtn");
    if (exportBtn) {
        exportBtn.onclick = async () => {
            if (barcodeData.length === 0) return alert("No data to export!");
            const fileName = await showFileNamePopup("SagarBarcode_Data"); if (!fileName) return;
            try {
                await syncBarcodeToSheet(fileName);
                const rows = [["Serial", "Photo", "Remark", "Date & Time"]];
                barcodeData.forEach(e => rows.push([e.module, e.image, e.remark, e.datetime]));
                await exportExcelFile(rows, fileName);
                alert("Google Sheet updated and " + getExportFormatLabel() + " file exported!");
            } catch (err) { alert("Export / Sheet update failed: " + err.message); }
        };
    }

    async function syncBarcodeToSheet(fileName = "") {
        // Export / WhatsApp: send every record in this batch so existing Sheet rows get the selected filename.
        // Copy / manual sync: send only records that have not been synced yet.
        const recordsToSync = fileName
            ? barcodeData.map(e => ({ ...e, fileName }))
            : barcodeData.filter(e => !e.synced);
        if (recordsToSync.length === 0) return true;

        const syncBtn = document.getElementById("syncBtn");
        if (syncBtn) { syncBtn.innerText = "Syncing..."; syncBtn.disabled = true; }
        try {
            await fetch(WEBAPP_URL, {
                method: "POST",
                mode: "no-cors",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(recordsToSync)
            });
            barcodeData.forEach(e => e.synced = true);
            localStorage.setItem("barcodeData", JSON.stringify(barcodeData));
            updateTable();
            return true;
        } catch (error) {
            throw new Error("Google Sheet sync failed: " + error.message);
        } finally {
            if (syncBtn) { syncBtn.innerText = "Update Google Sheet"; syncBtn.disabled = false; }
        }
    }

    const syncBtn = document.getElementById("syncBtn");
    if (syncBtn) {
        syncBtn.onclick = async () => {
            if (barcodeData.length === 0) return alert("No data to sync!");
            try { await syncBarcodeToSheet(); alert("Data Google Sheet mein update ho gaya!"); }
            catch (error) { alert("Sync Error: " + error.message); }
        };
    }

    // ==========================================
    // 6. COPY & EXPORT CSV (QR) 
    // ==========================================
    const copyQR = document.getElementById("copyQR");
    if (copyQR) {
        copyQR.onclick = () => {
            if (qrDataList.length === 0) return alert("No QR data to copy!");
            let text = "QR Data\tDate & Time\n";
            qrDataList.forEach(e => text += `${e.data}\t${e.time}\n`);
            navigator.clipboard.writeText(text).then(() => alert("Copied!")).catch(err => alert("Failed: " + err));
        };
    }
    
    const exportQR = document.getElementById("exportQR");
    if (exportQR) {
        exportQR.onclick = async () => {
            if (qrDataList.length === 0) return alert("No QR data to export!");
            const rows = [["QR Data", "Date & Time"]];
            qrDataList.forEach(e => rows.push([e.data, e.time]));
            try {
                await exportExcelFile(rows, "SagarQR_Data");
                alert("QR " + getExportFormatLabel() + " file exported!");
            } catch (error) { alert("QR Excel export failed: " + error.message); }
        };
    }

    const shareWaBtn = document.getElementById("shareWaBtn");
    if (shareWaBtn) {
        shareWaBtn.onclick = async () => {
            if (barcodeData.length === 0) return alert("Share karne ke liye koi data nahi hai!");
            const fileName = await showFileNamePopup("SagarBarcode_Data"); if (!fileName) return;
            const rows = [["Serial", "Photo", "Remark", "Date & Time"]];
            barcodeData.forEach(e => rows.push([e.module, e.image, e.remark, e.datetime]));
            // Start the browser share sheet immediately; do not wait for Google Sheet network sync.
            const shareTask = exportExcelFile(rows, fileName, true, "SagarBarcode Data", "Scanned Barcode Data file.");
            const syncTask = syncBarcodeToSheet(fileName);
            const [shareResult, syncResult] = await Promise.allSettled([shareTask, syncTask]);
            if (shareResult.status === "rejected" && shareResult.reason?.name !== "AbortError") {
                alert("CSV share failed: " + (shareResult.reason?.message || shareResult.reason));
            }
            if (syncResult.status === "rejected") {
                alert("CSV sharing/download is separate, but Google Sheet update failed: " + (syncResult.reason?.message || syncResult.reason));
            }
        };
    }

    const shareWaQRBtn = document.getElementById("shareWaQRBtn");
    if (shareWaQRBtn) {
        shareWaQRBtn.onclick = async () => {
            if (qrDataList.length === 0) return alert("Share karne ke liye koi QR data nahi hai!");
            const rows = [["QR Data", "Date & Time"]];
            qrDataList.forEach(e => rows.push([e.data, e.time]));
            await exportExcelFile(rows, "SagarQR_Data", true, "Sagar QR Data", "Scanned QR Data file.");
        };
    }
});
