import type { PublicMarketplaceGpuNode } from "@/lib/lium/types";
import { BRAND } from "@/lib/brand";

export type GpuCategory =
  | "datacenter"
  | "blackwell-pro"
  | "rtx"
  | "ai-system";

export interface GpuFaqItem {
  question: string;
  answer: string;
}

export interface GpuCatalogEntry {
  slug: string;
  name: string;
  shortName: string;
  browseQuery: string;
  category: GpuCategory;
  categoryLabel: string;
  architecture: string;
  vramGb: number;
  memoryType: string;
  memoryBandwidth: string;
  interconnect: string;
  tdp: string;
  tagline: string;
  description: string;
  metaDescription: string;
  bestFor: string[];
  workloads: {
    title: string;
    detail: string;
  }[];
  relatedSlugs: string[];
  highTierApproval?: boolean;
  matchModel: (normalizedModel: string) => boolean;
}

function norm(model: string): string {
  return model.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export const GPU_CATALOG: readonly GpuCatalogEntry[] = [
  {
    slug: "rtx-3090",
    name: "NVIDIA GeForce RTX 3090",
    shortName: "RTX 3090",
    browseQuery: "3090",
    category: "rtx",
    categoryLabel: "RTX Series",
    architecture: "NVIDIA Ampere",
    vramGb: 24,
    memoryType: "24 GB GDDR6X",
    memoryBandwidth: "936 GB/s",
    interconnect: "PCIe 4.0 x16",
    tdp: "350W",
    tagline:
      "Affordable 24 GB VRAM cloud GPU for LoRA fine-tuning, Stable Diffusion, ComfyUI, and 7B–14B LLM inference.",
    description:
      "The NVIDIA RTX 3090 delivers 24 GB of high-bandwidth GDDR6X memory at the lowest hourly cost in its VRAM class. Ideal for indie developers, image generation pipelines, QLoRA fine-tuning, and cost-sensitive prototyping with per-second prepaid billing.",
    metaDescription:
      "Rent dedicated NVIDIA RTX 3090 cloud GPUs (24 GB GDDR6X) with per-second prepaid billing, root SSH, one-click ComfyUI/PyTorch templates, and $0 auto-stop protection.",
    bestFor: [
      "Budget 24 GB fine-tuning (QLoRA / PEFT)",
      "ComfyUI & Stable Diffusion XL",
      "7B–14B quantized LLM serving",
      "Dev notebooks & CI evaluation",
    ],
    workloads: [
      {
        title: "Budget Image & Video Pipelines",
        detail:
          "Run SDXL, ControlNet, and lightweight ComfyUI workflows with 24 GB VRAM at entry-level hourly rates.",
      },
      {
        title: "QLoRA & Adapter Fine-Tuning",
        detail:
          "Fine-tune 7B–13B open-weight models using 4-bit quantization without paying datacenter GPU premiums.",
      },
      {
        title: "Always-Affordable Dev Sandbox",
        detail:
          "Test CUDA kernels, PyTorch training scripts, and inference containers with per-second billing and zero subscriptions.",
      },
    ],
    relatedSlugs: ["rtx-4090", "rtx-5090", "l40", "l40s"],
    matchModel: (m) => m.includes("3090"),
  },
  {
    slug: "rtx-4090",
    name: "NVIDIA GeForce RTX 4090",
    shortName: "RTX 4090",
    browseQuery: "4090",
    category: "rtx",
    categoryLabel: "RTX Series",
    architecture: "NVIDIA Ada Lovelace",
    vramGb: 24,
    memoryType: "24 GB GDDR6X",
    memoryBandwidth: "1,008 GB/s",
    interconnect: "PCIe 4.0 x16",
    tdp: "450W",
    tagline:
      "Best price-to-performance 24 GB cloud GPU with FP8 Tensor Cores for Flux, ComfyUI, LoRA training, and fast LLM inference.",
    description:
      "The NVIDIA RTX 4090 is the workhorse of indie AI engineering. With 4th-gen Tensor Cores, native FP8 acceleration, and 24 GB of GDDR6X memory, it crushes Flux LoRA training, ComfyUI generation, Whisper transcription, and fast vLLM/Ollama inference at a fraction of datacenter cost.",
    metaDescription:
      "Rent dedicated NVIDIA RTX 4090 cloud GPUs (24 GB VRAM, Ada Lovelace) billed per second. Launch ComfyUI, vLLM, Ollama, or PyTorch in one click with strict prepaid controls.",
    bestFor: [
      "Flux & SDXL LoRA training (Ostris AI Toolkit)",
      "High-speed ComfyUI & diffusion workflows",
      "Fast 8B–32B quantized vLLM / Ollama serving",
      "Audio, Whisper & multimodal batch jobs",
    ],
    workloads: [
      {
        title: "One-Click ComfyUI & Flux LoRA",
        detail:
          "Deploy ComfyUI or Ostris AI Toolkit in seconds with instant HTTPS access and persistent volume support for checkpoints.",
      },
      {
        title: "High-Throughput FP8 & INT4 Inference",
        detail:
          "Serve Llama, Qwen, and Mistral models via vLLM or Ollama with low latency and predictable per-second costs.",
      },
      {
        title: "Rapid Experimentation & Fine-Tuning",
        detail:
          "Iterate on datasets and hyperparameters fast, then shut down your pod immediately and pay only for exact seconds used.",
      },
    ],
    relatedSlugs: ["rtx-5090", "rtx-3090", "l40s", "h100"],
    matchModel: (m) => m.includes("4090"),
  },
  {
    slug: "rtx-5090",
    name: "NVIDIA GeForce RTX 5090",
    shortName: "RTX 5090",
    browseQuery: "5090",
    category: "rtx",
    categoryLabel: "RTX Series",
    architecture: "NVIDIA Blackwell",
    vramGb: 32,
    memoryType: "32 GB GDDR7",
    memoryBandwidth: "1,792 GB/s",
    interconnect: "PCIe 5.0 x16",
    tdp: "575W",
    tagline:
      "Next-gen Blackwell 32 GB GDDR7 cloud GPU with native FP4 Tensor Cores and 1.79 TB/s bandwidth for video AI and heavy diffusion.",
    description:
      "Built on NVIDIA Blackwell, the RTX 5090 upgrades to 32 GB of ultra-fast GDDR7 memory (1,792 GB/s) and 5th-gen Tensor Cores with native FP4 support. That extra 8 GB of VRAM and massive bandwidth jump makes it ideal for video generation models, Flux full-precision workflows, and larger local LLMs.",
    metaDescription:
      "Rent dedicated NVIDIA RTX 5090 cloud GPUs (32 GB GDDR7, Blackwell, FP4) billed per second. Ideal for video generation, ComfyUI, and high-speed LLM inference.",
    bestFor: [
      "AI video generation (Wan, Hunyuan, LTX)",
      "FP4 / FP8 quantized LLM inference",
      "Heavy ComfyUI & Flux workflows (>24 GB VRAM)",
      "Fast LoRA & dreambooth training",
    ],
    workloads: [
      {
        title: "Video Diffusion & Multimodal Models",
        detail:
          "32 GB GDDR7 unlocks modern video generation models and high-resolution Flux pipelines that spill past 24 GB cards.",
      },
      {
        title: "Blackwell FP4 Tensor Acceleration",
        detail:
          "Run FP4-quantized LLMs and diffusion transformers at dramatically higher tokens/sec and lower cost per generation.",
      },
      {
        title: "High-Bandwidth Single-GPU Fine-Tuning",
        detail:
          "Nearly 1.8 TB/s of memory bandwidth slashes step times on memory-bound training and evaluation runs.",
      },
    ],
    relatedSlugs: [
      "rtx-4090",
      "rtx-pro-6000-blackwell-server-edition",
      "rtx-pro-6000-blackwell-workstation-edition",
      "h100",
    ],
    matchModel: (m) => m.includes("5090"),
  },
  {
    slug: "rtx-pro-6000-blackwell-server-edition",
    name: "NVIDIA RTX PRO 6000 Blackwell Server Edition",
    shortName: "RTX PRO 6000 Blackwell Server",
    browseQuery: "RTX PRO 6000 Blackwell Server",
    category: "blackwell-pro",
    categoryLabel: "Blackwell Pro",
    architecture: "NVIDIA Blackwell",
    vramGb: 96,
    memoryType: "96 GB GDDR7 with ECC",
    memoryBandwidth: "1,792 GB/s",
    interconnect: "PCIe 5.0 x16 (Passive Server)",
    tdp: "600W (configurable)",
    tagline:
      "96 GB ECC GDDR7 datacenter Blackwell GPU engineered for dense 70B LLM serving, enterprise inference, and heavy video AI.",
    description:
      "The NVIDIA RTX PRO 6000 Blackwell Server Edition packs 96 GB of ECC GDDR7 memory into a passively cooled datacenter form factor. It bridges the gap between workstation GPUs and HBM datacenter accelerators—fitting 70B-parameter models in FP8/INT8 on a single GPU with FP4 Tensor Core acceleration.",
    metaDescription:
      "Rent NVIDIA RTX PRO 6000 Blackwell Server Edition cloud GPUs (96 GB ECC GDDR7) billed per second. Ideal for 70B LLM inference, video AI, and enterprise workloads.",
    bestFor: [
      "Single-GPU 70B+ LLM serving (FP8 / FP4)",
      "Enterprise vLLM & SGLang production inference",
      "Large-context multimodal & video models",
      "High-VRAM fine-tuning with ECC reliability",
    ],
    workloads: [
      {
        title: "Single-Card 70B Model Hosting",
        detail:
          "Fit Llama 3 70B or Qwen 72B in FP8/INT4 with generous KV-cache headroom on a single 96 GB GPU—avoiding multi-GPU tensor-parallel overhead.",
      },
      {
        title: "24/7 Datacenter Reliability",
        detail:
          "ECC GDDR7 memory and passive server cooling built for sustained production inference and batch processing.",
      },
      {
        title: "High-Resolution Video & 3D AI",
        detail:
          "96 GB VRAM handles long-sequence video generation, world models, and massive ComfyUI multi-model graphs effortlessly.",
      },
    ],
    relatedSlugs: [
      "rtx-pro-6000-blackwell-maxq-edition",
      "rtx-pro-6000-blackwell-workstation-edition",
      "h100",
      "h200",
    ],
    matchModel: (m) =>
      m.includes("6000") && m.includes("server"),
  },
  {
    slug: "rtx-pro-6000-blackwell-maxq-edition",
    name: "NVIDIA RTX PRO 6000 Blackwell Max-Q Edition",
    shortName: "RTX PRO 6000 Blackwell Max-Q",
    browseQuery: "RTX PRO 6000 Blackwell Max-Q",
    category: "blackwell-pro",
    categoryLabel: "Blackwell Pro",
    architecture: "NVIDIA Blackwell",
    vramGb: 96,
    memoryType: "96 GB GDDR7 with ECC",
    memoryBandwidth: "1,792 GB/s",
    interconnect: "PCIe 5.0 x16 (Max-Q 300W)",
    tdp: "300W",
    tagline:
      "Power-efficient 96 GB ECC GDDR7 Blackwell GPU designed for high-density multi-GPU pods and cost-optimized large-VRAM inference.",
    description:
      "The NVIDIA RTX PRO 6000 Blackwell Max-Q Edition delivers the full 96 GB of ECC GDDR7 memory and Blackwell FP4/FP8 Tensor Cores in a 300W Max-Q envelope. That efficiency enables dense multi-GPU hosts and lower operating costs for memory-bound LLM serving, RAG pipelines, and long-running batch inference.",
    metaDescription:
      "Rent NVIDIA RTX PRO 6000 Blackwell Max-Q Edition cloud GPUs (96 GB ECC GDDR7, 300W) billed per second. Cost-effective high-VRAM hosting for 70B LLMs and multi-GPU inference.",
    bestFor: [
      "Cost-optimized 96 GB VRAM LLM serving",
      "Dense multi-GPU inference & RAG clusters",
      "Long-running batch embedding & evaluation",
      "Large-context vLLM & Ollama deployments",
    ],
    workloads: [
      {
        title: "High-VRAM, Lower-Cost Inference",
        detail:
          "Get the full 96 GB ECC GDDR7 footprint for large models and long context windows at an attractive hourly rate.",
      },
      {
        title: "Dense Multi-GPU Scaling",
        detail:
          "300W Max-Q thermal design allows high GPU density per host for parallel batch jobs and multi-model serving.",
      },
      {
        title: "Blackwell FP4 & FP8 Efficiency",
        detail:
          "5th-gen Tensor Cores accelerate quantized transformers and diffusion models with strong performance per dollar.",
      },
    ],
    relatedSlugs: [
      "rtx-pro-6000-blackwell-server-edition",
      "rtx-pro-6000-blackwell-workstation-edition",
      "l40s",
      "h100",
    ],
    matchModel: (m) =>
      m.includes("6000") && (m.includes("maxq") || m.includes("max q")),
  },
  {
    slug: "rtx-pro-6000-blackwell-workstation-edition",
    name: "NVIDIA RTX PRO 6000 Blackwell Workstation Edition",
    shortName: "RTX PRO 6000 Blackwell Workstation",
    browseQuery: "RTX PRO 6000 Blackwell Workstation",
    category: "blackwell-pro",
    categoryLabel: "Blackwell Pro",
    architecture: "NVIDIA Blackwell",
    vramGb: 96,
    memoryType: "96 GB GDDR7 with ECC",
    memoryBandwidth: "1,792 GB/s",
    interconnect: "PCIe 5.0 x16 (600W Active)",
    tdp: "600W",
    tagline:
      "Peak-clock 96 GB ECC GDDR7 Blackwell GPU for intensive AI development, 3D rendering, simulation, and single-GPU fine-tuning.",
    description:
      "The NVIDIA RTX PRO 6000 Blackwell Workstation Edition pairs 96 GB of ECC GDDR7 memory with full 600W boost clocks. It is built for researchers, creative studios, and ML engineers who want maximum single-card compute and VRAM for fine-tuning, video generation, neural rendering, and interactive JupyterLab workflows.",
    metaDescription:
      "Rent NVIDIA RTX PRO 6000 Blackwell Workstation Edition cloud GPUs (96 GB ECC GDDR7, 600W) billed per second. Maximum single-GPU performance for AI training, rendering, and video AI.",
    bestFor: [
      "Single-GPU full & LoRA fine-tuning (up to 70B)",
      "High-resolution AI video & 3D neural rendering",
      "Interactive ML research & simulation",
      "Unthrottled 96 GB VRAM creative pipelines",
    ],
    workloads: [
      {
        title: "Full-Throttle 600W Blackwell Compute",
        detail:
          "Sustained peak boost clocks for compute-heavy training, diffusion sampling, and Blender/OptiX rendering.",
      },
      {
        title: "96 GB ECC VRAM for Zero OOMs",
        detail:
          "Load large base models, optimizers, and high-res batches in a single GPU without complex sharding.",
      },
      {
        title: "Instant Cloud Workstation",
        detail:
          "Spin up JupyterLab, ComfyUI, or SSH with persistent volumes—pay per second instead of buying a $8,000+ workstation.",
      },
    ],
    relatedSlugs: [
      "rtx-pro-6000-blackwell-server-edition",
      "rtx-pro-6000-blackwell-maxq-edition",
      "rtx-5090",
      "h100",
    ],
    matchModel: (m) =>
      m.includes("6000") && m.includes("workstation"),
  },
  {
    slug: "h100",
    name: "NVIDIA H100",
    shortName: "H100",
    browseQuery: "H100",
    category: "datacenter",
    categoryLabel: "Datacenter Flagship",
    architecture: "NVIDIA Hopper",
    vramGb: 80,
    memoryType: "80 GB HBM3",
    memoryBandwidth: "3.35 TB/s",
    interconnect: "NVLink (900 GB/s) / PCIe 5.0",
    tdp: "700W (SXM5)",
    tagline:
      "Industry-standard 80 GB HBM3 datacenter GPU with Transformer Engine FP8 for LLM pre-training, fine-tuning, and production serving.",
    description:
      "The NVIDIA H100 is the gold-standard AI datacenter GPU. Powered by the Hopper architecture, FP8 Transformer Engine, 80 GB of HBM3 memory, and 900 GB/s NVLink on SXM5 nodes, it delivers unmatched training throughput and ultra-low-latency vLLM inference—billed per second on dedicated Secure-tier hosts.",
    metaDescription:
      "Rent dedicated NVIDIA H100 80 GB HBM3 cloud GPUs billed per second with prepaid wallet controls. Launch PyTorch, vLLM, or custom clusters with root SSH and MCP automation.",
    bestFor: [
      "LLM pre-training & full-parameter fine-tuning",
      "Production vLLM / SGLang / TensorRT-LLM serving",
      "Multi-GPU NVLink distributed training (4x / 8x)",
      "FP8 Transformer Engine acceleration",
    ],
    workloads: [
      {
        title: "Multi-GPU Distributed Training",
        detail:
          "Scale across 4x or 8x H100 NVLink pods with PyTorch FSDP, DeepSpeed, or Megatron-LM at full 900 GB/s interconnect speed.",
      },
      {
        title: "High-Throughput Production Inference",
        detail:
          "3.35 TB/s HBM3 bandwidth and native FP8 deliver high tokens-per-second for latency-sensitive LLM APIs.",
      },
      {
        title: "Prepaid Budget Safety",
        detail:
          "Run H100 experiments without worrying about forgotten instances—automatic $0 stop protection and MCP idle shutdown keep costs tight.",
      },
    ],
    relatedSlugs: ["h200", "b200", "a100", "l40s"],
    matchModel: (m) => m.includes("h100"),
  },
  {
    slug: "h200",
    name: "NVIDIA H200",
    shortName: "H200",
    browseQuery: "H200",
    category: "datacenter",
    categoryLabel: "Datacenter Flagship",
    architecture: "NVIDIA Hopper",
    vramGb: 141,
    memoryType: "141 GB HBM3e",
    memoryBandwidth: "4.8 TB/s",
    interconnect: "NVLink (900 GB/s)",
    tdp: "700W",
    tagline:
      "141 GB HBM3e and 4.8 TB/s bandwidth—purpose-built for massive-context LLM inference, 70B+ single-GPU serving, and large-batch training.",
    description:
      "The NVIDIA H200 supercharges the Hopper architecture with 141 GB of HBM3e memory and 4.8 TB/s of bandwidth—nearly double the memory capacity of the H100. Run 70B models in full BF16 on a single GPU, hold massive KV caches for 128K+ context windows, and cut inference latency dramatically.",
    metaDescription:
      "Rent dedicated NVIDIA H200 141 GB HBM3e cloud GPUs (4.8 TB/s) billed per second. Ideal for 70B+ LLM inference, long-context serving, and multi-GPU Hopper training.",
    bestFor: [
      "70B+ LLM inference on a single GPU (BF16/FP8)",
      "Long-context (128K+) KV-cache heavy workloads",
      "Memory-bandwidth-bound MoE & reasoning models",
      "Large-batch distributed fine-tuning",
    ],
    workloads: [
      {
        title: "Ultra-Fast LLM & MoE Serving",
        detail:
          "4.8 TB/s HBM3e bandwidth accelerates decode tokens/sec on Llama 3, DeepSeek, Qwen, and Mixtral models.",
      },
      {
        title: "Massive Context Windows",
        detail:
          "141 GB per GPU keeps huge KV caches in VRAM for concurrent long-context users without paging.",
      },
      {
        title: "Drop-In Hopper Compatibility",
        detail:
          "Runs existing H100 CUDA, PyTorch, and vLLM stacks out of the box with immediate memory and speed gains.",
      },
    ],
    relatedSlugs: ["h100", "b200", "b300", "a100"],
    matchModel: (m) => m.includes("h200"),
  },
  {
    slug: "a100",
    name: "NVIDIA A100",
    shortName: "A100",
    browseQuery: "A100",
    category: "datacenter",
    categoryLabel: "Datacenter Proven",
    architecture: "NVIDIA Ampere",
    vramGb: 80,
    memoryType: "80 GB HBM2e",
    memoryBandwidth: "2.0 TB/s",
    interconnect: "NVLink (600 GB/s) / PCIe 4.0",
    tdp: "400W",
    tagline:
      "Battle-tested 80 GB HBM2e datacenter GPU for cost-effective LLM fine-tuning, scientific computing, and BF16 training.",
    description:
      "The NVIDIA A100 80 GB remains one of the most cost-effective HBM datacenter GPUs in production. With 80 GB of HBM2e memory, 2 TB/s bandwidth, and mature CUDA/PyTorch support, it is ideal for BF16 fine-tuning, HPC simulations, embeddings, and steady-state inference when you need 80 GB VRAM below H100 pricing.",
    metaDescription:
      "Rent dedicated NVIDIA A100 80 GB HBM2e cloud GPUs billed per second. Proven Ampere performance for LLM fine-tuning, PyTorch training, and HPC with prepaid billing.",
    bestFor: [
      "Cost-effective 80 GB BF16 fine-tuning",
      "Scientific computing & FP64 HPC workloads",
      "Batch inference & embedding generation",
      "Mature PyTorch / TensorFlow pipelines",
    ],
    workloads: [
      {
        title: "Value-Driven 80 GB Training",
        detail:
          "Train and fine-tune 7B–70B models with full 80 GB HBM2e capacity at a lower hourly rate than Hopper and Blackwell.",
      },
      {
        title: "HPC & Double-Precision (FP64)",
        detail:
          "Strong native FP64 Tensor Core throughput for molecular dynamics, physics simulations, and scientific ML.",
      },
      {
        title: "Predictable Prepaid Scaling",
        detail:
          "Spin up 1x to 8x A100 pods on demand with root SSH, persistent volumes, and per-second metering.",
      },
    ],
    relatedSlugs: ["h100", "l40s", "h200", "rtx-pro-6000-blackwell-server-edition"],
    matchModel: (m) => m.includes("a100"),
  },
  {
    slug: "b200",
    name: "NVIDIA B200",
    shortName: "B200",
    browseQuery: "B200",
    category: "datacenter",
    categoryLabel: "Blackwell Flagship",
    architecture: "NVIDIA Blackwell",
    vramGb: 180,
    memoryType: "180 GB HBM3e",
    memoryBandwidth: "8.0 TB/s",
    interconnect: "NVLink 5 (1.8 TB/s)",
    tdp: "1,000W",
    tagline:
      "Flagship Blackwell silicon with 180 GB HBM3e, 8 TB/s bandwidth, and FP4 Transformer Engine for frontier training and trillion-parameter inference.",
    description:
      "The NVIDIA B200 represents a generational leap in AI compute. Each GPU combines 180 GB of HBM3e memory, 8 TB/s of memory bandwidth, 1.8 TB/s 5th-gen NVLink, and a 2nd-gen Transformer Engine with native FP4 support—delivering dramatic speedups for frontier LLM training, reasoning models, and high-concurrency serving.",
    metaDescription:
      "Rent dedicated NVIDIA B200 180 GB HBM3e Blackwell cloud GPUs (8 TB/s) billed per second. Unmatched FP4/FP8 performance for frontier LLM training and inference.",
    bestFor: [
      "Frontier LLM & MoE pre-training",
      "Ultra-high-throughput FP4/FP8 inference",
      "Massive reasoning & multimodal models",
      "8x NVLink 5 distributed clusters (1.44 TB VRAM)",
    ],
    workloads: [
      {
        title: "2nd-Gen Transformer Engine (FP4)",
        detail:
          "Double inference throughput and fit massive frontier models in fewer GPUs using hardware-accelerated FP4 precision.",
      },
      {
        title: "8 TB/s Memory Bandwidth",
        detail:
          "Eliminate memory-bandwidth bottlenecks on autoregressive decoding and Mixture-of-Experts serving.",
      },
      {
        title: "1.8 TB/s NVLink 5 Clusters",
        detail:
          "Scale multi-GPU training and tensor-parallel serving with double the inter-GPU bandwidth of Hopper.",
      },
    ],
    relatedSlugs: ["b300", "h200", "h100", "rtx-pro-6000-blackwell-server-edition"],
    highTierApproval: true,
    matchModel: (m) => m.includes("b200"),
  },
  {
    slug: "b300",
    name: "NVIDIA B300",
    shortName: "B300",
    browseQuery: "B300",
    category: "datacenter",
    categoryLabel: "Blackwell Ultra",
    architecture: "NVIDIA Blackwell Ultra",
    vramGb: 288,
    memoryType: "288 GB HBM3e",
    memoryBandwidth: "8.0+ TB/s",
    interconnect: "NVLink 5 (1.8 TB/s)",
    tdp: "1,100W+",
    tagline:
      "Blackwell Ultra flagship with 288 GB HBM3e per GPU for extreme-scale reasoning models, massive RL post-training, and next-gen inference.",
    description:
      "The NVIDIA B300 (Blackwell Ultra) pushes single-GPU memory to an unprecedented 288 GB of HBM3e alongside enhanced FP4 compute and 1.8 TB/s NVLink 5. Designed for frontier AI labs running test-time compute, reinforcement learning post-training, and trillion-parameter MoE inference at scale.",
    metaDescription:
      "Rent NVIDIA B300 (Blackwell Ultra) 288 GB HBM3e cloud GPUs on VoltGPU. Extreme VRAM and FP4 compute for frontier reasoning models, RL post-training, and MoE serving.",
    bestFor: [
      "Trillion-parameter MoE & reasoning inference",
      "Large-scale RLHF / GRPO post-training",
      "Extreme long-context serving (288 GB/GPU)",
      "Frontier multi-GPU Blackwell Ultra clusters",
    ],
    workloads: [
      {
        title: "288 GB HBM3e Per GPU",
        detail:
          "Host massive Mixture-of-Experts models and huge KV caches with fewer nodes and lower cross-node latency.",
      },
      {
        title: "Built for Test-Time Compute & RL",
        detail:
          "Accelerated FP4 throughput and attention performance tailored for reasoning chains and reinforcement learning loops.",
      },
      {
        title: "Dedicated Secure-Tier Provisioning",
        detail:
          "Request high-tier access directly from your console for verified enterprise and research workloads.",
      },
    ],
    relatedSlugs: ["b200", "h200", "h100", "dgx-spark"],
    highTierApproval: true,
    matchModel: (m) => m.includes("b300") || m.includes("gb300"),
  },
  {
    slug: "l40",
    name: "NVIDIA L40",
    shortName: "L40",
    browseQuery: "L40",
    category: "datacenter",
    categoryLabel: "Datacenter Inference & Graphics",
    architecture: "NVIDIA Ada Lovelace",
    vramGb: 48,
    memoryType: "48 GB GDDR6 with ECC",
    memoryBandwidth: "864 GB/s",
    interconnect: "PCIe 4.0 x16",
    tdp: "300W",
    tagline:
      "Versatile 48 GB ECC Ada Lovelace datacenter GPU for 3D rendering, generative media, vision AI, and mid-size LLM inference.",
    description:
      "The NVIDIA L40 combines 48 GB of ECC GDDR6 memory with Ada Lovelace RT Cores and 4th-gen Tensor Cores. It excels at multimodal generative AI, 3D graphics rendering, Omniverse/Blender pipelines, and reliable 48 GB datacenter inference at a lower price point than HBM cards.",
    metaDescription:
      "Rent dedicated NVIDIA L40 48 GB ECC cloud GPUs billed per second. Ideal for 3D rendering, generative media, ComfyUI, and 32B–70B quantized LLM inference.",
    bestFor: [
      "3D rendering, ray tracing & visual computing",
      "48 GB ComfyUI & multi-model image/video pipelines",
      "32B–70B quantized LLM inference",
      "Vision AI & media transcoding",
    ],
    workloads: [
      {
        title: "48 GB ECC Creative & AI Pipelines",
        detail:
          "Double the VRAM of a 4090 with datacenter ECC reliability for large diffusion pipelines and multi-LoRA setups.",
      },
      {
        title: "RT Cores + Tensor Cores",
        detail:
          "Ideal for workloads blending neural rendering, Blender/OptiX, 3D Gaussian Splatting, and generative AI.",
      },
      {
        title: "Cost-Effective Datacenter Inference",
        detail:
          "Serve 32B models in FP8 or 70B models in INT4 on a single reliable PCIe datacenter card.",
      },
    ],
    relatedSlugs: ["l40s", "rtx-4090", "a100", "rtx-pro-6000-blackwell-maxq-edition"],
    matchModel: (m) =>
      /\bl40\b/.test(m) && !m.includes("l40s"),
  },
  {
    slug: "l40s",
    name: "NVIDIA L40S",
    shortName: "L40S",
    browseQuery: "L40S",
    category: "datacenter",
    categoryLabel: "Datacenter Inference",
    architecture: "NVIDIA Ada Lovelace",
    vramGb: 48,
    memoryType: "48 GB GDDR6 with ECC",
    memoryBandwidth: "864 GB/s",
    interconnect: "PCIe 4.0 x16",
    tdp: "350W",
    tagline:
      "High-throughput 48 GB ECC Ada Lovelace GPU with boosted FP8 Tensor Cores for production LLM inference, fine-tuning, and video AI.",
    description:
      "The NVIDIA L40S upgrades the L40 with higher FP8/BF16 Tensor Core performance and a 350W power envelope, making it one of the strongest universal datacenter GPUs for AI inference, fine-tuning, and multimodal generation. Get 48 GB of ECC memory without paying H100 rates.",
    metaDescription:
      "Rent dedicated NVIDIA L40S 48 GB ECC cloud GPUs billed per second. Boosted FP8 Tensor Cores for production vLLM inference, fine-tuning, and generative video.",
    bestFor: [
      "Production vLLM & SGLang inference (up to 70B INT4)",
      "48 GB LoRA & full fine-tuning",
      "Generative video, audio & ComfyUI at scale",
      "Cost-efficient alternative to A100/H100 for inference",
    ],
    workloads: [
      {
        title: "High-Efficiency FP8 Inference",
        detail:
          "4th-gen Tensor Cores with FP8 Transformer Engine support deliver strong tokens/sec per dollar for production APIs.",
      },
      {
        title: "48 GB Fine-Tuning Sweet Spot",
        detail:
          "Comfortably fine-tune 7B–32B models with larger batch sizes and longer sequence lengths than 24 GB RTX cards.",
      },
      {
        title: "Multimodal & Video Generation",
        detail:
          "48 GB ECC VRAM handles modern video diffusion, audio synthesis, and complex ComfyUI workflows reliably.",
      },
    ],
    relatedSlugs: ["l40", "h100", "a100", "rtx-4090"],
    matchModel: (m) => m.includes("l40s"),
  },
  {
    slug: "dgx-spark",
    name: "NVIDIA DGX Spark",
    shortName: "DGX Spark",
    browseQuery: "DGX Spark",
    category: "ai-system",
    categoryLabel: "Grace Blackwell AI System",
    architecture: "NVIDIA Grace Blackwell (GB10)",
    vramGb: 128,
    memoryType: "128 GB Unified LPDDR5x",
    memoryBandwidth: "273 GB/s (Unified)",
    interconnect: "NVLink-C2C (CPU-GPU Coherent)",
    tdp: "Compact System",
    tagline:
      "128 GB unified-memory Grace Blackwell GB10 system for prototyping 70B–200B FP4 models, agentic workflows, and NVIDIA AI stack dev.",
    description:
      "NVIDIA DGX Spark brings the Grace Blackwell GB10 Superchip and 128 GB of coherent unified memory to the cloud. Prototype, fine-tune, and run inference on models up to 200B parameters in FP4 without hitting discrete VRAM walls—using the exact same CUDA and NVIDIA AI software stack as datacenter Blackwell.",
    metaDescription:
      "Rent NVIDIA DGX Spark (Grace Blackwell GB10, 128 GB unified memory) in the cloud billed per second. Prototype 70B–200B FP4 models and agentic AI with zero hardware upfront.",
    bestFor: [
      "Prototyping 70B–200B models in FP4",
      "Unified-memory AI agents & local RAG stacks",
      "Grace Blackwell (ARM64 + CUDA) development",
      "Low-cost 128 GB memory footprint for research",
    ],
    workloads: [
      {
        title: "128 GB Coherent Unified Memory",
        detail:
          "Load massive FP4 models and datasets seamlessly across CPU and GPU memory via NVLink-C2C without PCIe bottlenecks.",
      },
      {
        title: "Blackwell FP4 Prototyping",
        detail:
          "Develop and validate FP4 quantization and inference pipelines before scaling out to B200 or B300 datacenter clusters.",
      },
      {
        title: "Try Before You Buy",
        detail:
          "Test NVIDIA DGX Spark on demand with per-second prepaid billing instead of waiting on hardware lead times.",
      },
    ],
    relatedSlugs: [
      "b200",
      "b300",
      "rtx-pro-6000-blackwell-workstation-edition",
      "h200",
    ],
    matchModel: (m) =>
      m.includes("dgx spark") || m.includes("spark") || m.includes("gb10"),
  },
] as const;

const GPU_BY_SLUG = new Map<string, GpuCatalogEntry>(
  GPU_CATALOG.map((gpu) => [gpu.slug, gpu])
);

export function getGpuBySlug(slug: string): GpuCatalogEntry | undefined {
  return GPU_BY_SLUG.get(slug.trim().toLowerCase());
}

export function findGpuCatalogEntryByModel(
  gpuModel: string
): GpuCatalogEntry | undefined {
  const normalized = norm(gpuModel);
  if (!normalized) return undefined;
  return GPU_CATALOG.find((entry) => entry.matchModel(normalized));
}

export function matchNodesForGpu(
  nodes: PublicMarketplaceGpuNode[],
  gpu: GpuCatalogEntry
): PublicMarketplaceGpuNode[] {
  return nodes.filter((node) => gpu.matchModel(norm(node.gpuModel)));
}

export function buildGpuFaqs(
  gpu: GpuCatalogEntry,
  liveMinPrice?: number
): GpuFaqItem[] {
  const priceAnswer =
    liveMinPrice !== undefined
      ? `Live ${gpu.shortName} pods on ${BRAND.name} currently start at $${liveMinPrice.toFixed(2)} per GPU/hour, metered per second on a strict prepaid wallet. There are no subscriptions or minimum commitments.`
      : `${gpu.shortName} pods on ${BRAND.name} are billed per second using prepaid credits with no subscriptions or surprise invoices. Check the live marketplace for current hourly rates as inventory updates in real time.`;

  const faqs: GpuFaqItem[] = [
    {
      question: `How much does it cost to rent an ${gpu.shortName} on ${BRAND.name}?`,
      answer: priceAnswer,
    },
    {
      question: `How much VRAM does the ${gpu.name} have?`,
      answer: `The ${gpu.name} comes with ${gpu.memoryType} (${gpu.memoryBandwidth} memory bandwidth) on the ${gpu.architecture} architecture, making it well suited for ${gpu.bestFor[0].toLowerCase()} and ${gpu.bestFor[1].toLowerCase()}.`,
    },
    {
      question: `Can I deploy one-click AI apps or connect via MCP on ${gpu.shortName}?`,
      answer: `Yes. You can launch curated templates (PyTorch, JupyterLab, vLLM, Ollama, ComfyUI) with root SSH and exposed HTTPS ports, or let Claude, Cursor, and Claude Code quote, deploy, and stop ${gpu.shortName} pods automatically via ${BRAND.name}'s Remote MCP server.`,
    },
    {
      question: gpu.highTierApproval
        ? `Do I need approval to deploy ${gpu.shortName} pods?`
        : `What happens if my prepaid balance runs out while my ${gpu.shortName} pod is running?`,
      answer: gpu.highTierApproval
        ? `${gpu.shortName} is a high-tier flagship GPU that requires a quick one-time access approval from your console to prevent abuse and ensure capacity for verified workloads. Once approved, you can deploy immediately with per-second prepaid billing.`
        : `We send low-balance alerts before your wallet hits $0. If your balance reaches $0, running ${gpu.shortName} pods stop automatically so you never get hit with runaway cloud bills. Attach a persistent volume to keep weights and datasets safe across sessions.`,
    },
  ];

  return faqs;
}
