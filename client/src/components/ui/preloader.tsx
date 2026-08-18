"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

const words = ["Rain", "Regen", "Lluvia", "Pluie", "Дождь"];
const LOGO_URL = "/assets/raindetector-logo.webp";

const opacity = {
  initial: {
    opacity: 0,
  },
  enter: {
    opacity: 1,
    transition: { duration: 0.6, delay: 0.1 },
  },
};

const slideUp = {
  initial: {
    top: 0,
  },
  exit: {
    top: "-100vh",
    transition: { duration: 0.8, ease: [0.76, 0, 0.24, 1] as const, delay: 0.2 },
  },
};

interface PreloaderProps {
  onComplete?: () => void;
}

export default function Preloader({ onComplete }: PreloaderProps) {
  const [index, setIndex] = useState(0);
  const [dimension, setDimension] = useState({ width: 0, height: 0 });
  const [isExiting, setIsExiting] = useState(false);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    document.body.classList.add("preloader-active");
    setDimension({ width: window.innerWidth, height: window.innerHeight });

    const handleResize = () => {
      setDimension({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      document.body.classList.remove("preloader-active");
    };
  }, []);

  useEffect(() => {
    if (index === words.length - 1) {
      const exitTimer = setTimeout(() => {
        setIsExiting(true);
        const completeTimer = setTimeout(() => {
          document.body.classList.remove("preloader-active");
          onCompleteRef.current?.();
        }, 1000);
        return () => clearTimeout(completeTimer);
      }, 700);
      return () => clearTimeout(exitTimer);
    }

    const timer = setTimeout(
      () => {
        setIndex((prev) => prev + 1);
      },
      index === 0 ? 650 : 260,
    );

    return () => clearTimeout(timer);
  }, [index]);

  const initialPath = `M0 0 L${dimension.width} 0 L${dimension.width} ${dimension.height} Q${dimension.width / 2} ${dimension.height + 300} 0 ${dimension.height} L0 0`;
  const targetPath = `M0 0 L${dimension.width} 0 L${dimension.width} ${dimension.height} Q${dimension.width / 2} ${dimension.height} 0 ${dimension.height} L0 0`;

  const curve = {
    initial: {
      d: initialPath,
      transition: { duration: 0.7, ease: [0.76, 0, 0.24, 1] as const },
    },
    exit: {
      d: targetPath,
      transition: { duration: 0.7, ease: [0.76, 0, 0.24, 1] as const, delay: 0.3 },
    },
  };

  return (
    <motion.div
      variants={slideUp}
      initial="initial"
      animate={isExiting ? "exit" : "initial"}
      className="fixed inset-0 w-screen h-screen flex flex-col justify-between p-6 md:p-12 bg-black z-[99999999] overflow-hidden select-none"
      style={{ position: "fixed" }}
      role="status"
      aria-label="Loading RainDetector"
    >
      {dimension.width > 0 && (
        <>
          <div className="preloader-grain" aria-hidden="true" />
          <div className="preloader-orbit orbit-one" aria-hidden="true" />
          <div className="preloader-orbit orbit-two" aria-hidden="true" />

          {/* Header */}
          <motion.div variants={opacity} initial="initial" animate="enter" className="preloader-header relative z-10">
            <span>RD / 01</span>
            <span>Weather office / signal boot</span>
            <span>12—08—26</span>
          </motion.div>

          {/* Stage */}
          <div className="preloader-stage relative z-10 my-auto">
            <div className="preloader-arc arc-one" aria-hidden="true" />
            <div className="preloader-arc arc-two" aria-hidden="true" />
            <img className="preloader-mark" src={LOGO_URL} alt="" aria-hidden="true" />

            <div className="preloader-word-stage" style={{ position: "relative", zIndex: 2, display: "grid", placeItems: "center" }}>
              <AnimatePresence mode="popLayout">
                <motion.span
                  key={index}
                  className={`preloader-word preloader-word-${index}`}
                  initial={{ opacity: 0, y: 18, filter: "blur(8px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -18, filter: "blur(8px)" }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] as const }}
                  aria-hidden="true"
                >
                  {words[index]}
                </motion.span>
              </AnimatePresence>
            </div>

            <span className="preloader-word-shadow" aria-hidden="true">
              RainDetector
            </span>
            <div className="preloader-baseline" aria-hidden="true">
              <span />
            </div>
          </div>

          {/* Footer */}
          <motion.div variants={opacity} initial="initial" animate="enter" className="preloader-footer relative z-10">
            <span>Calibrating local rain signal</span>
            <span style={{ display: "inline-flex", overflow: "hidden" }}>
              <AnimatePresence mode="wait">
                <motion.span
                  key={index}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="preloader-counter"
                >
                  0{index + 1} / 05
                </motion.span>
              </AnimatePresence>
            </span>
          </motion.div>

          <svg className="absolute top-0 left-0 w-full h-[calc(100%+300px)] pointer-events-none z-0">
            <motion.path variants={curve} initial="initial" animate={isExiting ? "exit" : "initial"} fill="#070b13" />
          </svg>
        </>
      )}
    </motion.div>
  );
}
